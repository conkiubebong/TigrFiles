import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {mkdir, mkdtemp, rename, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {promisify} from "node:util";

const exec = promisify(execFile);
const linux = process.argv[2] === "debian";
const binary = process.env.TIGR_NATIVE_BIN;
assert(binary, "Set TIGR_NATIVE_BIN to the native launcher");
const temporary = await mkdtemp(resolve("out/search-index-"));
const localRoot = join(temporary, "Tệp thử");
const cache = join(temporary, "Chỉ mục");
await mkdir(localRoot);
await mkdir(cache);
const original = ["Báo cáo.txt", "Báo cáo.txt dự thảo", "A Báo cáo.txt"];
for (const name of original) {
  await writeFile(join(localRoot, name), "nguồn");
}
const distro = ["-d", "Debian", "--exec"];
const options = {windowsHide: true, timeout: 30000};
const wslPath = async (path) => (await exec("wsl.exe", [...distro, "wslpath", "-a", path], options)).stdout.trim();
const root = linux ? await wslPath(localRoot) : localRoot;
const index = linux ? await wslPath(cache) : cache;
const run = async (args) => {
  const {stdout, stderr} = linux
    ? await exec("wsl.exe", [...distro, binary, ...args], options)
    : await exec(binary, args, options);
  assert.equal(stderr, "");
  return stdout.trim().split(/\r?\n/);
};
const build = async (slot) => assert.deepEqual(await run(["--search-index-build", root, index, slot]), ["ready"]);
const query = async (slot, needle) => {
  const [status, unreadable, ...rows] = await run(["--search-index-query", root, index, slot, needle]);
  assert.equal(status, "complete");
  assert.equal(unreadable, "0");
  return rows.map(row => {
    const fields = row.split("|");
    assert.equal(fields.length, 4);
    assert(Number(fields[2]) > 0, "Search results include live modification time");
    return Buffer.from(fields[3], "hex").toString();
  });
};
await build("1");
assert.deepEqual(await query("1", "BÁO CÁO.TXT"), original);
assert.deepEqual(await query("1", "dự thảo"), [original[1]]);
await rename(join(localRoot, original[0]), join(localRoot, "Báo cáo mới.txt"));
assert.deepEqual(await query("1", "BÁO CÁO.TXT"), original.slice(1));
assert.deepEqual(await query("1", "mới.txt"), []);
await build("0");
assert.deepEqual(await query("0", "MỚI.TXT"), ["Báo cáo mới.txt"]);
assert.deepEqual(await query("1", "MỚI.TXT"), []);
console.log((linux ? "Debian" : "Windows") + ": snapshot reuse, Unicode matching, ranking, live results and refresh passed.");
