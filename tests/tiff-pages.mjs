import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {mkdtemp, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {promisify} from "node:util";
import {singleEntryZip} from "./zip-fixture.mjs";

const binary = process.env.TIGR_NATIVE_BIN;
assert(binary, "Set TIGR_NATIVE_BIN to the native launcher from a package");
const root = await mkdtemp(resolve(process.env.TIGR_TEST_VOLUME ?? "out", "tiff-fixture-"));

function makeTiff(pages, {big = false, little = true, cycle = false} = {}) {
  const headerSize = big ? 16 : 8;
  const slot = big ? 8 : 4;
  const prefix = big ? 8 : 2;
  const entrySize = big ? 20 : 12;
  const tags = 11;
  const ifdSize = prefix + tags * entrySize + slot;
  const bitsSize = big ? 0 : 6;
  const offsets = [];
  let size = headerSize;
  for (const page of pages) {
    offsets.push(size);
    size += ifdSize + bitsSize + page.width * page.height * 3;
    size += size % 2;
  }
  const data = Buffer.alloc(size);
  const short = (at, v) => data[little ? "writeUInt16LE" : "writeUInt16BE"](v, at);
  const long = (at, v) => data[little ? "writeUInt32LE" : "writeUInt32BE"](v, at);
  const count = (at, v, classicWrite) => big
    ? data[little ? "writeBigUInt64LE" : "writeBigUInt64BE"](BigInt(v), at)
    : classicWrite(at, v);
  data.write(little ? "II" : "MM", 0, "ascii");
  short(2, big ? 43 : 42);
  if (big) short(4, 8);
  count(big ? 8 : 4, offsets[0], long);
  for (const [index, page] of pages.entries()) {
    const at = offsets[index];
    const bits = at + ifdSize;
    const start = bits + bitsSize;
    const length = page.width * page.height * 3;
    count(at, tags, short);
    const entries = [
      [256, 4, page.width], [257, 4, page.height], [258, 3, [8, 8, 8]],
      [259, 3, page.compression ?? 1], [262, 3, 2], [273, 4, start],
      [274, 3, page.orientation ?? 1], [277, 3, 3], [278, 4, page.height],
      [279, 4, length], [284, 3, 1]
    ];
    for (const [i, [field, type, value]] of entries.entries()) {
      const entry = at + prefix + i * entrySize;
      const fieldValue = entry + 4 + slot;
      short(entry, field);
      short(entry + 2, type);
      count(entry + 4, Array.isArray(value) ? value.length : 1, long);
      if (Array.isArray(value)) {
        if (!big) long(fieldValue, bits);
        for (const [sample, bitsPerSample] of value.entries()) {
          short((big ? fieldValue : bits) + sample * 2, bitsPerSample);
        }
      } else if (type === 3) short(fieldValue, value);
      else long(fieldValue, value);
    }
    count(at + prefix + tags * entrySize, offsets[index + 1] ?? (cycle ? offsets[0] : 0), long);
    for (let pos = start; pos < start + length; pos += 3) {
      for (let channel = 0; channel < 3; channel++) data[pos + channel] = page.rgb[channel];
    }
  }
  return data;
}

const red = {width: 680, height: 260, rgb: [210, 25, 30]};
const green = {width: 360, height: 720, rgb: [25, 190, 44], orientation: 6};
const blue = {width: 400, height: 600, rgb: [18, 70, 220]};
const sample = makeTiff([red, green, blue]);
await writeFile(join(root, "Bản quét.tif"), sample);
await writeFile(join(root, "Bản quét BigTIFF.tiff"), makeTiff([green, blue], {big: true, little: false}));
await writeFile(join(root, "Bản quét ZIP.zip"), singleEntryZip("Ảnh/Trong ZIP.tiff", sample, {deflate: true}));
await writeFile(join(root, "Trang lỗi.tiff"), makeTiff([{...red, compression: 4}, green]));
await writeFile(join(root, "Chu kỳ.tif"), makeTiff([blue, green], {cycle: true}));
await writeFile(join(root, "Đứt TIFF.tiff"), sample.subarray(0, 60));

const exec = promisify(execFile);
async function preview(name, page = 0, mode = "pages", edge = 512, member = "") {
  const result = await exec(binary, ["--preview-worker", root, name, member, mode, String(page), String(edge)], {
    encoding: "buffer", windowsHide: true, timeout: 15000, maxBuffer: 8 * 1024 * 1024,
    env: {...process.env, TIGR_FILES_LANGUAGE: "vi"}
  });
  return result.stdout;
}
function assertPage(packet, width, height, pages, color) {
  assert.equal(packet[0], 3);
  assert.equal(packet.readUInt16LE(1), width);
  assert.equal(packet.readUInt16LE(3), height);
  assert.equal(packet.readUInt32LE(5), pages);
  assert.equal(packet.length, 9 + width * height * 4);
  assert.deepEqual([...packet.subarray(9, 13)], color);
}
assertPage(await preview("Bản quét.tif"), 512, 195, 3, [30, 25, 210, 255]);
const rotated = await preview("Bản quét.tif", 1, "pages", 768);
assertPage(rotated, 720, 360, 3, [44, 190, 25, 255]);
assertPage(await preview("Bản quét.tif", 2), 341, 512, 3, [220, 70, 18, 255]);
assertPage(await preview("Bản quét BigTIFF.tiff", 1), 341, 512, 2, [220, 70, 18, 255]);
assert.deepEqual(await preview("Bản quét ZIP.zip", 1, "pages", 768, "Ảnh/Trong ZIP.tiff"), rotated);
const thumbnail = await preview("Bản quét.tif", 2, "thumb");
assert.equal(thumbnail[0], 2);
assert.equal(thumbnail.readUInt16LE(1), 96);
assert.deepEqual([...thumbnail.subarray(5, 9)], [30, 25, 210, 255]);
const badPage = await preview("Trang lỗi.tiff");
assert.equal(badPage[0], 5);
assert.equal(badPage.readUInt32LE(5), 2);
assert.match(badPage.subarray(9).toString("utf8"), /Không thể hiển thị trang TIFF này/);
assertPage(await preview("Trang lỗi.tiff", 1), 512, 256, 2, [44, 190, 25, 255]);
assert.equal((await preview("Bản quét.tif", 3))[0], 1);
assert.equal((await preview("Bản quét.tif", 0, "pages", 999))[0], 1);
assert.equal((await preview("Chu kỳ.tif"))[0], 1);
assert.equal((await preview("Đứt TIFF.tiff"))[0], 1);
console.log("TIFF pages, big-endian BigTIFF, orientation, ZIP, thumbnails and bad-page recovery passed.");
console.log("TIFF fixtures: " + root);
