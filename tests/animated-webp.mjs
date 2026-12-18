import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {mkdtemp, readFile, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {promisify} from "node:util";
import {singleEntryZip} from "./zip-fixture.mjs";

const binary = process.env.TIGR_NATIVE_BIN;
assert(binary, "Set TIGR_NATIVE_BIN to the native launcher from a package");
const root = await mkdtemp(resolve(process.env.TIGR_TEST_VOLUME ?? "out", "webp-fixture-"));
const sample = await readFile("tests/fixtures/media/animation.webp");

function chunks(file) {
  const result = [];
  for (let offset = 12; offset + 8 <= file.length;) {
    const size = file.readUInt32LE(offset + 4);
    const next = offset + 8 + size + (size & 1);
    result.push(Buffer.from(file.subarray(offset, next)));
    offset = next;
  }
  return result;
}

function riff(list) {
  const content = Buffer.concat(list);
  const header = Buffer.from("RIFF\0\0\0\0WEBP");
  header.writeUInt32LE(content.length + 4, 4);
  return Buffer.concat([header, content]);
}

const [extended, control, first, second] = chunks(sample);
first.writeUIntLE(1000, 20, 3);
second.writeUIntLE(1300, 20, 3);
control.writeUInt16LE(1, 12);
const timed = riff([extended, control, first, second]);
await writeFile(join(root, "Một lượt.webp"), timed);
const forever = Buffer.from(control);
forever.writeUInt16LE(0, 12);
await writeFile(join(root, "Chạy mãi.webp"), riff([extended, forever, first, second]));
await writeFile(join(root, "Ảnh WebP.zip"), singleEntryZip("Ảnh/Trong ZIP.webp", timed, {deflate: true}));

const rotated = Buffer.from(extended);
rotated[8] |= 8;
const exif = chunks(await readFile("tests/fixtures/media/oriented-alpha.webp")).find(chunk => chunk.toString("ascii", 0, 4) === "EXIF");
assert(exif);
await writeFile(join(root, "Xoay.webp"), riff([rotated, control, first, second, exif]));

const invalid = Buffer.from(second);
invalid[32] ^= 255;
await writeFile(join(root, "Ảnh hỏng.webp"), riff([extended, control, first, invalid]));
const records = count => Array.from({length: count}, (_, i) => i % 2 ? second : first);
await writeFile(join(root, "Nhiều khung.webp"), riff([extended, forever, ...records(220)]));
await writeFile(join(root, "Quá giới hạn.webp"), riff([extended, forever, ...records(241)]));
await writeFile(join(root, "Ảnh tĩnh.webp"), riff([second.subarray(24)]));
await writeFile(join(root, "Một khung.webp"), riff([extended, control, first]));

const exec = promisify(execFile);
async function preview(name, mode = "animation", member = "") {
  const reply = await exec(binary, ["--preview-worker", root, name, member, mode], {
    encoding: "buffer", windowsHide: true, timeout: 15000, maxBuffer: 10 * 1024 * 1024
  });
  return reply.stdout;
}

const decoded = await preview("Một lượt.webp");
const stride = 4 + 144 * 72 * 4;
assert.equal(decoded[0], 4);
assert.equal(decoded.readUInt16LE(1), 144);
assert.equal(decoded.readUInt16LE(3), 72);
assert.equal(decoded.readUInt16LE(5), 2);
assert.equal(decoded.readUInt32LE(7), 1);
assert.equal(decoded.length, 11 + stride * 2);
assert.equal(decoded.readUInt32LE(11), 1000);
assert.equal(decoded.readUInt32LE(11 + stride), 1300);
assert.deepEqual([...decoded.subarray(15, 19)], [197, 144, 21, 255]);
const poster = await preview("Một lượt.webp", "preview");
assert.deepEqual(decoded.subarray(15, 11 + stride), poster.subarray(5));
const still = await preview("Ảnh tĩnh.webp");
assert.equal(still[0], 2);
assert.deepEqual(decoded.subarray(15 + stride), still.subarray(5));
assert.notDeepEqual(poster, still);
const oriented = await preview("Xoay.webp");
assert.equal(oriented[0], 4);
assert.equal(oriented.readUInt16LE(1), 72);
assert.equal(oriented.readUInt16LE(3), 144);
assert.equal((await preview("Chạy mãi.webp")).readUInt32LE(7), 0);
assert.deepEqual(await preview("Ảnh WebP.zip", "animation", "Ảnh/Trong ZIP.webp"), decoded);
assert.equal((await preview("Ảnh hỏng.webp"))[0], 1);
assert.equal((await preview("Một lượt.webp", "thumb"))[0], 2);
assert.deepEqual(await preview("Quá giới hạn.webp"), poster);
assert.deepEqual(await preview("Một khung.webp"), poster);
const scaled = await preview("Nhiều khung.webp");
assert.equal(scaled[0], 4);
assert.equal(scaled.readUInt16LE(5), 220);
assert(scaled.readUInt16LE(1) < 144);
const area = scaled.readUInt16LE(1) * scaled.readUInt16LE(3) * 220;
assert(area <= 2_000_000 && area > 1_800_000);
assert.equal(scaled.length, 11 + (area + 220) * 4);
console.log("Animated WebP timing, loops, pixels, EXIF, ZIP, scaling and poster fallback passed.");
console.log("WebP fixtures: " + root);
