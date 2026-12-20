import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {mkdtemp, readFile, truncate, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {promisify} from "node:util";

import {singleEntryZip} from "./zip-fixture.mjs";

const binary = process.env.TIGR_NATIVE_BIN;
assert(binary, "Set TIGR_NATIVE_BIN to the extracted native launcher");
const fixtures = resolve("tests/fixtures/media");
const root = await mkdtemp(resolve(process.env.TIGR_TEST_VOLUME ?? "out", "avc-poster-"));
const avc = await readFile(join(fixtures, "avc-poster.mp4"));
const mpeg4 = await readFile(join(fixtures, "motion.mp4"));
await writeFile(join(root, "clip.mp4"), avc);
await writeFile(join(root, "legacy.mp4"), mpeg4);
await writeFile(join(root, "short.mp4"), avc.subarray(0, 24));
await writeFile(join(root, "too-large.mp4"), avc);
await truncate(join(root, "too-large.mp4"), 8 * 1024 * 1024 + 1);
await writeFile(join(root, "collection.zip"), singleEntryZip("Media/clip.mp4", avc, {deflate: true}));
await writeFile(join(root, "broken.zip"), singleEntryZip("Media/clip.mp4", avc, {badCrc: true}));

const exec = promisify(execFile);
async function preview(path, member = "", mode = "thumb") {
  const {stdout, stderr} = await exec(binary, ["--preview-worker", root, path, member, mode], {
    windowsHide: true, encoding: "buffer", timeout: 15000
  });
  assert.equal(stderr.length, 0, stderr.toString());
  return stdout;
}

const still = await preview("clip.mp4");
assert.equal(still[0], 2);
assert.equal(still.readUInt16LE(1), 64);
assert.equal(still.readUInt16LE(3), 48);
assert.equal(still.length, 5 + 64 * 48 * 4);
const colors = new Set();
for (let index = 5; index < still.length; index += 4) {
  colors.add(still.readUIntLE(index, 3));
  assert.equal(still[index + 3], 255);
}
assert(colors.size > 16, "The poster contains distinct pixels from the decoded frame");
assert.deepEqual(await preview("clip.mp4", "", "preview"), still);
assert.deepEqual(await preview("collection.zip", "Media/clip.mp4"), still);
for (const [path, member] of [["legacy.mp4", ""], ["short.mp4", ""], ["too-large.mp4", ""], ["broken.zip", "Media/clip.mp4"]]) {
  assert.equal((await preview(path, member)).length, 0, path);
}
console.log("DMIV AVC still, ZIP parity, and unsupported, truncated, oversized and corrupt input handling passed.");
