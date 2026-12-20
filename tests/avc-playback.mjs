import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {mkdtemp, readFile, rm, truncate, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {promisify} from "node:util";

const binary = process.env.TIGR_NATIVE_BIN;
assert(binary, "Set TIGR_NATIVE_BIN to the extracted native launcher");
const fixtures = resolve("tests/fixtures/media");
const exec = promisify(execFile);

async function clip(path) {
  const {stdout, stderr} = await exec(binary, ["--avc-clip", path], {
    windowsHide: true, encoding: "buffer", maxBuffer: 13 * 1024 * 1024, timeout: 20000,
  });
  assert.equal(stderr.length, 0, stderr.toString());
  return stdout;
}

async function checkFrames(name, width, height, count, seconds) {
  const frames = await clip(join(fixtures, name));
  const imageLength = width * height + 2 * Math.ceil(width / 2) * Math.ceil(height / 2);
  const stride = 6 + imageLength;
  assert.equal(frames.length, 20 + count * stride, name);
  assert.equal(frames.readUInt32LE(0), width);
  assert.equal(frames.readUInt32LE(4), height);
  assert.equal(frames.readUInt32LE(16), count);
  assert.equal(count * frames.readUInt32LE(12), seconds * frames.readUInt32LE(8));
  for (let index = 0; index < count; index++) {
    assert.equal(frames.toString("ascii", 20 + index * stride, 26 + index * stride), "FRAME\n");
  }
  return frames;
}

const moving = await checkFrames("avc-playback.mp4", 96, 64, 90, 6);
await checkFrames("avc-poster.mp4", 64, 48, 15, 1);
const stride = 6 + 96 * 64 * 3 / 2;
assert.notDeepEqual(moving.subarray(26, 20 + stride), moving.subarray(26 + 15 * stride, 20 + 16 * stride));
for (const name of ["avc-with-audio.mp4", "motion.mp4"]) {
  assert.equal((await clip(join(fixtures, name))).length, 0, name);
}

const root = await mkdtemp(resolve(process.env.TIGR_TEST_VOLUME ?? "out", "avc-clip-"));
try {
  const source = await readFile(join(fixtures, "avc-poster.mp4"));
  const edited = Buffer.from(source);
  const edit = edited.indexOf("elst");
  assert(edit >= 4);
  edited.writeUInt32BE(1, edit + 16);
  const rotated = Buffer.from(source);
  const track = rotated.indexOf("tkhd");
  assert(track >= 4);
  rotated.writeUInt32BE(0, track + 44);
  for (const [name, bytes] of [["edited.mp4", edited], ["rotated.mp4", rotated], ["truncated.mp4", source.subarray(0, 24)], ["oversized.mp4", source]]) {
    const path = join(root, name);
    await writeFile(path, bytes);
    if (name === "oversized.mp4") await truncate(path, 8 * 1024 * 1024 + 1);
    assert.equal((await clip(path)).length, 0, name);
  }
} finally {
  await rm(root, {recursive: true});
}
console.log("DMIV AVC frames, media clock, scope checks and invalid input passed.");
