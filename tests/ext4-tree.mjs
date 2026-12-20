import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {copyFile, mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile} from "node:fs/promises";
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
async function collect(folder, target, extent = bytes, importing = false, selectedImage = image) {
  const command = importing ? "--ext4-import-tree" : "--ext4-export-tree";
  const {stdout} = await exec(binary, [command, selectedImage, "0", extent, folder, target],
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

  const writable = process.env.TIGR_EXT4_WRITABLE_FIXTURE || join(temp, "writable.ext4");
  await copyFile(image, writable);
  const source = join(temp, "source");
  await mkdir(join(source, "Nhánh", "Rỗng"), {recursive: true});
  await writeFile(join(source, "Tệp.txt"), "Dữ liệu nhập thử.\n");
  await writeFile(join(source, "Nhánh", "Empty.bin"), "");
  await writeFile(join(source, "Nhánh", "Binary.bin"), Buffer.from([0, 7, 255, 34]));
  const destination = "/Dữ liệu nhập";
  assert.deepEqual(await collect(source, destination, bytes, true, writable), {state: "saved", text: destination});
  await writeFile(join(source, "Tệp.txt"), "Different");
  assert.equal((await collect(source, destination, bytes, true, writable)).state, "error");
  const roundTrip = join(temp, "Round trip");
  assert.equal((await collect(destination, roundTrip, bytes, false, writable)).state, "saved");
  assert.equal(await readFile(join(roundTrip, "Tệp.txt"), "utf8"), "Dữ liệu nhập thử.\n");
  assert.deepEqual(await readdir(join(roundTrip, "Nhánh", "Rỗng")), []);
  assert.equal((await stat(join(roundTrip, "Nhánh", "Empty.bin"))).size, 0);
  assert.deepEqual(await readFile(join(roundTrip, "Nhánh", "Binary.bin")), Buffer.from([0, 7, 255, 34]));
  const linkTree = join(temp, "linked");
  await mkdir(linkTree);
  await symlink(source, join(linkTree, "refused"), process.platform === "win32" ? "junction" : "dir");
  assert.equal((await collect(linkTree, "/Rejected", bytes, true, writable)).state, "error");
  const largeTree = join(temp, "large");
  await mkdir(largeTree);
  await writeFile(join(largeTree, "too-large.bin"), Buffer.alloc(Number(bytes), 42));
  assert.equal((await collect(largeTree, "/Too large", bytes, true, writable)).state, "error");
  const helper = join(resolve(binary, ".."), process.platform === "win32" ? "rust-fs-ext4.exe" : "rust-fs-ext4");
  const {stdout} = await exec(helper, ["fs", writable, "ls", "/"], {windowsHide: true, timeout: 20000});
  const names = JSON.parse(stdout).map(item => item.name);
  assert(names.includes("Dữ liệu nhập"));
  assert(!names.some(name => name.startsWith(".tigr-ext4-import-") || ["Rejected", "Too large"].includes(name)));
  console.log("Verified ext4 tree import, no overwrite, Unicode, empty entries and cleanup after a full image");
} finally {
  await rm(temp, {recursive: true});
}
