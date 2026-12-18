import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {mkdtemp, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {promisify} from "node:util";
import {singleEntryZip} from "./zip-fixture.mjs";

const binary = process.env.TIGR_NATIVE_BIN;
assert(binary, "Set TIGR_NATIVE_BIN to the native launcher from a package");
const root = await mkdtemp(resolve(process.env.TIGR_TEST_VOLUME ?? "out", "gif-fixture-"));

function gif(repeat, frames, complete = true) {
  const header = Buffer.from("47494638396101000100800000ff00000000ff", "hex");
  const loop = repeat === null ? Buffer.alloc(0) : Buffer.concat([
    Buffer.from("21ff0b4e45545343415045322e300301", "hex"),
    Buffer.from([repeat & 255, repeat >> 8, 0])
  ]);
  const body = frames.map(([color, delay]) => Buffer.from([
    0x21, 0xf9, 4, 0, delay & 255, delay >> 8, 0, 0,
    0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0,
    2, 2, 0x44 | (color << 3), 1, 0
  ]));
  return Buffer.concat([header, loop, ...body, complete ? Buffer.from([0x3b]) : Buffer.alloc(0)]);
}

const timed = gif(1, [[0, 100], [1, 130]]);
await writeFile(join(root, "Có giới hạn.gif"), timed);
await writeFile(join(root, "Chạy mãi.gif"), gif(0, [[0, 100], [1, 100]]));
await writeFile(join(root, "Một lượt.gif"), gif(null, [[0, 100], [1, 100]]));
await writeFile(join(root, "Một khung.gif"), gif(0, [[0, 0]]));
await writeFile(join(root, "Ảnh động.zip"), singleEntryZip("Ảnh/Trong ZIP.gif", timed, {deflate: true}));
await writeFile(join(root, "Quá giới hạn.gif"), gif(0, Array.from({length: 241}, (_, i) => [i % 2, 0])));
await writeFile(join(root, "Ảnh hỏng.gif"), gif(null, [[0, 0], [1, 0]], false));

const exec = promisify(execFile);
async function preview(name, mode = "animation", member = "") {
  const reply = await exec(binary, ["--preview-worker", root, name, member, mode], {
    encoding: "buffer", windowsHide: true, timeout: 15000
  });
  return reply.stdout;
}

const clipped = await preview("Có giới hạn.gif");
assert.equal(clipped.length, 27);
assert.equal(clipped[0], 4);
assert.equal(clipped.readUInt16LE(1), 1);
assert.equal(clipped.readUInt16LE(3), 1);
assert.equal(clipped.readUInt16LE(5), 2);
assert.equal(clipped.readUInt32LE(7), 2);
assert.equal(clipped.readUInt32LE(11), 1000);
assert.deepEqual([...clipped.subarray(15, 19)], [0, 0, 255, 255]);
assert.equal(clipped.readUInt32LE(19), 1300);
assert.deepEqual([...clipped.subarray(23, 27)], [255, 0, 0, 255]);
assert.deepEqual(await preview("Ảnh động.zip", "animation", "Ảnh/Trong ZIP.gif"), clipped);
assert.equal((await preview("Chạy mãi.gif")).readUInt32LE(7), 0);
assert.equal((await preview("Một lượt.gif")).readUInt32LE(7), 1);
assert.equal((await preview("Ảnh hỏng.gif"))[0], 1);
const poster = [2, 1, 0, 1, 0, 0, 0, 255, 255];
assert.deepEqual([...(await preview("Có giới hạn.gif", "thumb"))], poster);
assert.deepEqual([...(await preview("Một khung.gif"))], poster);
assert.deepEqual([...(await preview("Quá giới hạn.gif"))], poster);
console.log("GIF delays, pixels, loop modes, ZIP, thumbnail, malformed input and poster fallback passed.");
console.log("GIF fixtures: " + root);
