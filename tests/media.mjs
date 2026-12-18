import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {mkdtemp, writeFile} from "node:fs/promises";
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
const preview = async (name, mode) => {
  const {stdout, stderr} = await native(["--preview-worker", root, name, "", mode]);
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

assert.equal((await preview("ảnh lỗi.png", "thumb")).length, 0);
const error = await preview("ảnh lỗi.png", "preview");
assert.equal(error[0], 1);
assert.match(error.subarray(5).toString(), /Không thể đọc/);
const text = await preview("đọc.txt", "preview");
assert.equal(text[0], 1);
assert.equal(text.subarray(5).toString(), "Dòng đầu\nDòng thứ hai");

const {stdout, stderr} = await native([root, "--smoke-media", root + "/media"], true);
assert.match(stdout.toString(), /native thumbnails, preview identity and search thumbnails passed/, stderr.toString());
console.log((linux ? "Debian" : "Windows") + ": PNG, GIF, TIFF, text and corrupt preview packets plus native media replay passed.");
console.log("Framebuffer captures: " + local);
