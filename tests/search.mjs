import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {mkdir, mkdtemp, rename, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {promisify} from "node:util";

const exec = promisify(execFile);
const linux = process.platform === "linux";
const binary = process.env.TIGR_NATIVE_BIN;
assert(binary, "Set TIGR_NATIVE_BIN to the native launcher");
const temporary = await mkdtemp(resolve("out/search-index-"));
const localRoot = join(temporary, "Tệp thử");
const external = join(temporary, "Kho phụ");
const nested = join(localRoot, "Thư mục con");
const cache = join(temporary, "Chỉ mục");
await mkdir(localRoot);
await mkdir(cache);
await mkdir(external);
await mkdir(nested);
const original = ["Báo cáo.txt", "Báo cáo.txt dự thảo", "A Báo cáo.txt"];
for (const name of original) {
  await writeFile(join(localRoot, name), "nguồn");
}
const options = {windowsHide: true, timeout: 30000};
const root = localRoot;
const externalRoot = external;
const nestedRoot = nested;
const index = cache;
const run = async (args) => {
  const {stdout, stderr} = await exec(binary, args, options);
  assert.equal(stderr, "");
  return stdout.trim().split(/\r?\n/);
};
const build = async (slot, places = []) => assert.deepEqual(await run(["--search-index-build", root, index, slot, ...places]), ["ready"]);
const query = async (slot, needle, places = []) => {
  const [status, unreadable, ...rows] = await run(["--search-index-query", root, index, slot, needle, ...places]);
  assert.equal(status, "complete");
  assert.equal(unreadable, "0");
  return rows.map(row => {
    const fields = row.split("|");
    assert.equal(fields.length, 5);
    assert(Number(fields[2]) > 0, "Search results include live modification time");
    const name = Buffer.from(fields[3], "hex").toString();
    return places.length ? [name, Number(fields[4])] : name;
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
await writeFile(join(localRoot, "Ảnh.txt"), "chính");
await writeFile(join(external, "Ảnh.txt"), "phụ");
await writeFile(join(nested, "Ảnh.txt"), "tệp có hai đường tìm");
const places = [externalRoot, nestedRoot];
await build("1", places);
assert.deepEqual(await query("1", "ẢNH.TXT", places), [
  ["Ảnh.txt", 0], ["Thư mục con/Ảnh.txt", 0], ["Ảnh.txt", 1]
]);
await rename(external, join(temporary, "Đã ngắt kết nối mô phỏng"));
assert.deepEqual(await query("1", "ẢNH.TXT", places), [["Ảnh.txt", 0], ["Thư mục con/Ảnh.txt", 0]]);
console.log((linux ? "Debian" : "Windows") + ": snapshot reuse, Unicode matching, ranking, live results, refresh, multiple roots, overlapping roots and live location loss passed.");

if (process.env.TIGR_TEST_SEARCH_PATTERNS === "1") {
  for (const name of ["IMG_é001.jpg", "IMG_é0001.jpg", "DOC12.txt", "doc99.txt", "doc123.txt", "DOC1.txt", "Budget, revised.txt"]) {
    await writeFile(join(localRoot, name), "indexed");
  }
  await build("0");
  const wildcard = await query("0", "IMG_????.jpg | DOC12.txt, DOC1.txt");
  assert.deepEqual(wildcard.slice(0, 2).sort(), ["DOC1.txt", "DOC12.txt"]);
  assert.deepEqual(wildcard.slice(2), ["IMG_é001.jpg"]);
  assert.deepEqual((await query("0", "regex:^(doc|misc)[0-9]{2,3}[.]txt$")).sort(), ["DOC12.txt", "doc99.txt", "doc123.txt"].sort());
  assert.deepEqual(await query("0", "re:(?-i:^[A-Z]+[0-9]{2}[.]txt$)"), ["DOC12.txt"]);
  assert.deepEqual(await query("0", "literal:Budget, revised"), ["Budget, revised.txt"]);
  assert.deepEqual(await query("0", "DOC12.txt | *.txt").then(results => results.filter(name => name === "DOC12.txt")), ["DOC12.txt"]);
  for (const pattern of ["re:[", "regex:  ", "a".repeat(1025)]) {
    assert.deepEqual(await run(["--search-index-query", root, index, "0", pattern]), ["invalid-query", "0"]);
  }
  console.log("Filename alternatives, Unicode wildcard, regex modifiers, literal punctuation, deduplication and invalid input passed.");
}
