import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {randomUUID} from "node:crypto";
import {readFile, readdir} from "node:fs/promises";
import {isAbsolute, join} from "node:path";
import {promisify} from "node:util";

const binary = process.env.TIGR_NATIVE_BIN;
const root = process.env.TIGR_TEST_VOLUME;
assert(binary && root && isAbsolute(root), "Set TIGR_NATIVE_BIN and TIGR_TEST_VOLUME to the absolute test mount");
const seed = "tigr-volume-fixture.txt";
const seedPath = join(root, seed);
const original = Buffer.from("Tigr volume fixture\n");
assert.deepEqual(await readFile(seedPath), original, "Use a disposable, preseeded volume");

const exec = promisify(execFile);
const run = (...args) => exec(binary, args, {encoding: "buffer", windowsHide: true, timeout: 15000});
const preview = await run("--preview-worker", root, seed, "", "preview");
assert.deepEqual(preview.stdout.subarray(5), original);

const before = (await readdir(root)).sort();
const name = `tigr-read-only-${randomUUID()}`;
for (const args of [
  ["mkdir", "", "", name, "ask"],
  ["rename", seed, "", name + ".txt", "ask"],
  ["compress", seed, "", "", "ask"],
]) {
  const result = await run("--file-op", root, ...args);
  const [state, , detail] = result.stdout.toString("utf8").replaceAll("\r\n", "\n").split("\n");
  assert.equal(state, "error");
  assert.match(detail, /^Ổ đĩa chỉ đọc\./);
}
assert.deepEqual(await readFile(seedPath), original);
assert.deepEqual((await readdir(root)).sort(), before);
console.log("Read-only volume preview, mkdir, rename, ZIP rejection and unchanged directory passed.");
