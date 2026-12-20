import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join, resolve} from "node:path";
import {promisify} from "node:util";

const exec = promisify(execFile);
const binary = process.env.TIGR_NATIVE_BIN;
const fixture = process.env.TIGR_EXT4_TREE_FIXTURE;
assert(binary && fixture, "Set TIGR_NATIVE_BIN and TIGR_EXT4_TREE_FIXTURE");
const image = resolve(fixture);
const bytes = String((await stat(image)).size);
const temp = await mkdtemp(join(tmpdir(), "tigr-ext4-tree-test-"));
async function collect(folder, target, extent = bytes) {
  const {stdout} = await exec(binary, ["--ext4-export-tree", image, "0", extent, folder, target],
    {windowsHide: true, timeout: 50000, env: {...process.env, TIGR_FILES_LANGUAGE: "en"}});
  const [state, encoded] = stdout.trimEnd().split(/\r?\n/);
  return {state, text: Buffer.from(encoded, "hex").toString("utf8")};
}
try {
  const exported = join(temp, "Bản sao");
  const result = await collect("/Cây thư mục", exported);
  assert.deepEqual(result, {state: "saved", text: exported});
  assert.equal(await readFile(join(exported, "Tệp gốc.txt"), "utf8"), "Nội dung thử nghiệm.\n");
  assert.deepEqual(await readFile(join(exported, "Nhánh", "raw.bin")), Buffer.from([1, 0, 255, 128, 2]));
  assert.equal((await stat(join(exported, "Nhánh", "Tệp rỗng"))).size, 0);
  assert.deepEqual(await readdir(join(exported, "Nhánh", "Thư mục rỗng")), []);
  const occupied = join(temp, "Occupied");
  await mkdir(occupied);
  await writeFile(join(occupied, "sentinel"), "Original");
  assert.equal((await collect("/Cây thư mục", occupied)).state, "error");
  assert.deepEqual(await readdir(occupied), ["sentinel"]);
  assert.equal(await readFile(join(occupied, "sentinel"), "utf8"), "Original");
  const blocked = join(temp, "Refused");
  assert.equal((await collect("/Has link", blocked)).state, "error");
  assert.equal((await collect("/Has invalid name", blocked)).state, "error");
  assert.equal((await collect("/Cây thư mục", blocked, "512")).state, "error");
  assert.deepEqual((await readdir(temp)).sort(), ["Bản sao", "Occupied"].sort());
  console.log("Verified ext4 tree export, Unicode, empty entries, collision, links and partition bounds");
} finally {
  await rm(temp, {recursive: true});
}
