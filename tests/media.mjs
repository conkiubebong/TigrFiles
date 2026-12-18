import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {copyFile, mkdtemp, readFile, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {promisify} from "node:util";

const exec = promisify(execFile);
const linux = process.argv[2] === "debian";
const binary = process.env.TIGR_NATIVE_BIN;
assert(binary, "Set TIGR_NATIVE_BIN to the native launcher");
const local = await mkdtemp(resolve("out/media-fixture-"));
const images = [
  ["ảnh thử.png", 144, 72, [40, 30, 240, 255], "iVBORw0KGgoAAAANSUhEUgAAAJAAAABICAIAAACWSeutAAAAxklEQVR4nO3RQQ3AIADAQJgQ3vhXhoRp4EWa3Clo0nnWHnR8rwO4Y1iMYTGGxRgWY1iMYTGGxRgWY1iMYTGGxRgWY1iMYTGGxRgWY1iMYTGGxRgWY1iMYTGGxRgWY1iMYTGGxRgWY1iMYTGGxRgWY1iMYTGGxRgWY1iMYTGGxRgWY1iMYTGGxRgWY1iMYTGGxRgWY1iMYTGGxRgWY1iMYTGGxRgWY1iMYTGGxRgWY1iMYTGGxRgWY1iMYTGGxRgWY1iMYaPlBzs+AcYlHKbPAAAAAElFTkSuQmCC"],
  ["ảnh thử.gif", 144, 72, [70, 170, 30, 255], "R0lGODdhkABIAIEAAB6qRgAAAAAAAAAAACwAAAAAkABIAEAIpQABCBxIsKDBgwgTKlzIsKHDhxAjSpxIsaLFixgzatzIsaPHjyBDihxJsqTJkyhTqlzJsqXLlzBjypxJs6bNmzhz6tzJs6fPn0CDCh1KtKjRo0iTKl3KtKnTp1CjSp1KtarVq1izat3KtavXr2DDih1LtqzZs2jTql3Ltq3bt3Djyp1Lt67du3jz6t3Lt6/fv4ADCx5MuLDhw4gTK17MuLHjx0gDAgA7"],
  ["ảnh thử.tiff", 3, 2, [240, 70, 30, 255], "SUkqABYAAACAB4jPCBQSBwWEQOAgAAoAAAEDAAEAAAADAAAAAQEDAAEAAAACAAAAAgEDAAMAAACUAAAAAwEDAAEAAAAFAAAABgEDAAEAAAACAAAAEQEEAAEAAAAIAAAAFQEDAAEAAAADAAAAFgEDAAEAAAACAAAAFwEEAAEAAAANAAAAHAEDAAEAAAABAAAAAAAAAAgACAAIAA=="]
];

for (const [name, , , , data] of images) {
  await writeFile(join(local, name), Buffer.from(data, "base64"));
}
const photoFixtures = [
  ["ảnh thử baseline.jpg", "rotated-baseline.jpg", 72, 144, [240, 60, 30, 255], 3],
  ["ảnh thử progressive.jpeg", "gray-progressive.jpeg", 80, 48, [114, 114, 114, 255], 2],
  ["ảnh thử alpha.webp", "oriented-alpha.webp", 36, 72, [110, 160, 40, 128], 0],
  ["ảnh thử động.webp", "animation.webp", 144, 72, [197, 144, 21, 255], 0]
];
for (const [name, source] of photoFixtures) {
  await copyFile(join("tests/fixtures/media", source), join(local, name));
}
await copyFile("tests/fixtures/media/image.zip", join(local, "image.zip"));
const oversized = await readFile("tests/fixtures/media/rotated-baseline.jpg");
const frame = oversized.indexOf(Buffer.from([0xff, 0xc0]));
assert(frame >= 0);
oversized.writeUInt16BE(5000, frame + 5);
oversized.writeUInt16BE(5000, frame + 7);
await writeFile(join(local, "oversized.jpg"), oversized);
await writeFile(join(local, "broken.webp"), "broken");
await writeFile(join(local, "ảnh lỗi.png"), Buffer.from("bad png"));
await writeFile(join(local, "đọc.txt"), "Dòng đầu\nDòng thứ hai");

const distro = ["-d", "Debian", "--exec"];
const options = {windowsHide: true, encoding: "buffer", timeout: 45000};
const root = linux
  ? (await exec("wsl.exe", [...distro, "wslpath", "-a", local], options)).stdout.toString().trim()
  : local;
const native = (args, window = false) => linux
  ? exec("wsl.exe", [...distro, ...(window ? ["xvfb-run", "-a"] : []), binary, ...args], options)
  : exec(binary, args, options);
const preview = async (name, mode, member = "") => {
  const {stdout, stderr} = await native(["--preview-worker", root, name, member, mode]);
  assert.equal(stderr.length, 0, stderr.toString());
  return stdout;
};

for (const [name, width, height, color] of images) {
  for (const mode of ["preview", "thumb"]) {
    const result = await preview(name, mode);
    const factor = mode === "thumb" ? Math.min(1, 96 / Math.max(width, height)) : 1;
    const w = Math.max(1, Math.floor(width * factor));
    const h = Math.max(1, Math.floor(height * factor));
    assert.equal(result[0], 2, name);
    assert.equal(result.readUInt16LE(1), w, name);
    assert.equal(result.readUInt16LE(3), h, name);
    assert.equal(result.length, 5 + w * h * 4, name);
    assert.deepEqual([...result.subarray(5, 9)], color, name);
  }
}

for (const [name, , width, height, color, tolerance] of photoFixtures) {
  for (const mode of ["preview", "thumb"]) {
    const packet = await preview(name, mode);
    const edge = Math.max(width, height, mode === "thumb" ? 96 : 512);
    const limit = mode === "thumb" ? 96 : 512;
    const w = Math.floor(width * limit / edge);
    const h = Math.floor(height * limit / edge);
    assert.equal(packet[0], 2, name + ": " + packet.subarray(5).toString());
    assert.equal(packet.readUInt16LE(1), w, name);
    assert.equal(packet.readUInt16LE(3), h, name);
    assert.equal(packet.length, 5 + w * h * 4, name);
    for (let channel = 0; channel < color.length; channel++) {
      assert(Math.abs(packet[5 + channel] - color[channel]) <= tolerance, name + ": " + [...packet.subarray(5, 9)]);
    }
  }
}
const archived = await preview("image.zip", "preview", "Ảnh/chụp.jpg");
assert.equal(archived[0], 2);
assert.equal(archived.readUInt16LE(1), 72);
assert.equal(archived.readUInt16LE(3), 144);
for (const bad of ["oversized.jpg", "broken.webp"]) {
  assert.equal((await preview(bad, "thumb")).length, 0, bad);
  assert.equal((await preview(bad, "preview"))[0], 1, bad);
}

assert.equal((await preview("ảnh lỗi.png", "thumb")).length, 0);
const error = await preview("ảnh lỗi.png", "preview");
assert.equal(error[0], 1);
assert.match(error.subarray(5).toString(), /Không thể đọc/);
const text = await preview("đọc.txt", "preview");
assert.equal(text[0], 1);
assert.equal(text.subarray(5).toString(), "Dòng đầu\nDòng thứ hai");

const {stdout, stderr} = await native([root, "--smoke-media", root + "/media"], true);
assert.match(stdout.toString(), /native thumbnails, preview identity and search thumbnails passed/, stderr.toString());
console.log((linux ? "Debian" : "Windows") + ": PNG, GIF, TIFF, JPEG, WebP, ZIP and native thumbnail replay passed.");
console.log("Framebuffer captures: " + local);
