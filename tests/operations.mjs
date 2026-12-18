import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {mkdtemp, readFile, writeFile, mkdir, readdir, stat} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join, resolve as absolute} from "node:path";
import {promisify} from "node:util";
import {crc32, deflateRawSync} from "node:zlib";

const exec = promisify(execFile);
const linux = process.argv[2] === "debian";
const binary = process.env.TIGR_NATIVE_BIN;
assert(binary, "Set TIGR_NATIVE_BIN to the extracted native launcher");
const local = await mkdtemp(absolute("out/ops-fixture-"));
const distro = ["-d", "Debian", "--exec"];
const wsl = async (args) => (await exec("wsl.exe", [...distro, ...args], {windowsHide: true})).stdout;

function zip(entries) {
  const items = [], directory = [];
  let offset = 0;
  for (const [path, text] of entries) {
    const name = Buffer.from(path);
    const data = Buffer.from(text);
    const packed = deflateRawSync(data);
    const crc = crc32(data);
    const localHead = Buffer.alloc(30);
    localHead.writeUInt32LE(0x04034b50, 0);
    localHead.writeUInt16LE(20, 4);
    localHead.writeUInt16LE(0x800, 6);
    localHead.writeUInt16LE(8, 8);
    localHead.writeUInt32LE(crc, 14);
    localHead.writeUInt32LE(packed.length, 18);
    localHead.writeUInt32LE(data.length, 22);
    localHead.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    items.push(localHead, name, packed);
    directory.push(central, name);
    offset += localHead.length + name.length + packed.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.reduce((size, item) => size + item.length, 0), 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...items, ...directory, end]);
}

await mkdir(join(local, "Nơi đến"));
await mkdir(join(local, "Thư mục", "Thư mục con"), {recursive: true});
await writeFile(join(local, "đọc.txt"), "nguồn");
await writeFile(join(local, "đổi.txt"), "đổi tên");
await writeFile(join(local, "move.txt"), "di chuyển");
await writeFile(join(local, "case.txt"), "giữ hoa thường");
await writeFile(join(local, "race.txt"), "song song");
await writeFile(join(local, "Nơi đến", "đọc.txt"), "đích ban đầu");
await writeFile(join(local, "Thư mục", "Thư mục con", "tệp.txt"), "tệp con");
await writeFile(join(local, "good.zip"), zip([["Ghi chú/hướng dẫn.txt", "Nội dung ZIP"]]));
await writeFile(join(local, "bad.zip"), zip([["ok.txt", "ok"], ["../outside.txt", "bad"]]));
await writeFile(join(local, "collision.zip"), zip([["Tệp.txt", "first"], ["tệp.txt", "second"]]));
const badCrc = zip([["good.txt", "one"], ["broken.txt", "bad"]]);
const end = badCrc.length - 22;
const directory = badCrc.readUInt32LE(end + 16);
const second = directory + 46 + Buffer.byteLength("good.txt");
const secondLocal = badCrc.readUInt32LE(second + 42);
badCrc.writeUInt32LE(0, second + 16);
badCrc.writeUInt32LE(0, secondLocal + 14);
await writeFile(join(local, "broken.zip"), badCrc);

let root = local;
let external;
if (linux) {
  root = (await wsl(["mktemp", "-d", "/tmp/tigr-files-ops-XXXXXX"])).trim();
  const translated = (await wsl(["wslpath", "-a", local])).trim();
  await wsl(["cp", "-a", translated + "/.", root]);
  external = (await wsl(["mktemp", "-d", "/dev/shm/tigr-files-ops-XXXXXX"])).trim();
  assert.notEqual(
    (await wsl(["stat", "-c", "%d", root])).trim(),
    (await wsl(["stat", "-c", "%d", external])).trim()
  );
} else {
  external = await mkdtemp(join(tmpdir(), "tigr-files-ops-"));
  assert.notEqual((await stat(root)).dev, (await stat(external)).dev);
}

function pathAt(base, relative) {
  return linux ? base + "/" + relative : join(base, relative);
}
async function operation(verb, source, dest = "Nơi đến", name = "", policy = "ask") {
  const args = ["--file-op", root, verb, source, dest, name, policy];
  const {stdout, stderr} = linux
    ? await exec("wsl.exe", [...distro, binary, ...args], {windowsHide: true, timeout: 25000})
    : await exec(binary, args, {windowsHide: true, timeout: 25000});
  assert.equal(stderr, "");
  const [code, target, detail] = stdout.replace(/\r\n/g, "\n").split("\n");
  return {code, target, detail};
}
async function expect(code, verb, source, dest, name, policy) {
  const result = await operation(verb, source, dest, name, policy);
  assert.equal(result.code, code, JSON.stringify({verb, source, ...result}));
  return result;
}
async function contents(relative, base = root) {
  const full = pathAt(base, relative);
  return linux ? wsl(["cat", "--", full]) : readFile(full, "utf8");
}
async function absent(relative, base = root) {
  const full = pathAt(base, relative);
  if (linux) await assert.rejects(wsl(["test", "-e", full]));
  else await assert.rejects(stat(full), {code: "ENOENT"});
}
async function names(relative, base = root) {
  const full = pathAt(base, relative);
  return linux ? (await wsl(["ls", "-A", "--", full])).trim().split("\n") : readdir(full);
}

await expect("done", "mkdir", "", "Nơi đến", "Thư mục mới");
await expect("conflict", "mkdir", "", "Nơi đến", "Thư mục mới");
await expect("done", "mkdir", "", "Nơi đến", "Thư mục mới", "keep");
await expect("error", "mkdir", "", "Nơi đến", "../ngoài");
assert((await names("Nơi đến")).includes("Thư mục mới (2)"));
const folderRace = await Promise.all([operation("mkdir", "", "", "Đua"), operation("mkdir", "", "", "Đua")]);
assert.deepEqual(folderRace.map((item) => item.code).sort(), ["conflict", "done"]);
await expect("conflict", "copy", "đọc.txt");
assert.equal(await contents("Nơi đến/đọc.txt"), "đích ban đầu");
await expect("done", "copy", "đọc.txt", "Nơi đến", "", "keep");
assert.equal(await contents("Nơi đến/đọc (2).txt"), "nguồn");
await expect("done", "copy", "Thư mục");
assert.equal(await contents("Nơi đến/Thư mục/Thư mục con/tệp.txt"), "tệp con");
await expect("error", "copy", "Thư mục", "Thư mục/Thư mục con");
await expect("error", "move", "Thư mục", "Thư mục");
await expect("conflict", "rename", "đổi.txt", "", "đọc.txt");
assert.equal(await contents("đổi.txt"), "đổi tên");
await expect("done", "rename", "đổi.txt", "", "đọc.txt", "keep");
assert.equal(await contents("đọc (2).txt"), "đổi tên");
await expect("done", "rename", "case.txt", "", "CASE.txt");
assert((await names("")).includes("CASE.txt"));
await expect("error", "rename", "CASE.txt", "", "CON.txt");
await expect("done", "move", "move.txt");
await absent("move.txt");
assert.equal(await contents("Nơi đến/move.txt"), "di chuyển");
const race = await Promise.all([operation("copy", "race.txt"), operation("copy", "race.txt")]);
assert.deepEqual(race.map((item) => item.code).sort(), ["conflict", "done"]);
await expect("done", "extract", "good.zip");
assert.equal(await contents("Nơi đến/good/Ghi chú/hướng dẫn.txt"), "Nội dung ZIP");
await expect("conflict", "extract", "good.zip");
await expect("done", "extract", "good.zip", "Nơi đến", "", "keep");
assert.equal(await contents("Nơi đến/good (2)/Ghi chú/hướng dẫn.txt"), "Nội dung ZIP");
await expect("error", "extract", "bad.zip");
await expect("error", "extract", "collision.zip");
await expect("error", "extract", "broken.zip");
for (const name of ["bad", "collision", "broken", "outside.txt"]) await absent("Nơi đến/" + name);
await expect("done", "compress", "Thư mục");
await expect("conflict", "compress", "Thư mục");
await expect("done", "compress", "Thư mục", "Nơi đến", "", "keep");
await expect("done", "extract", "Nơi đến/Thư mục.zip", "", "", "keep");
assert.equal(await contents("Thư mục (2)/Thư mục/Thư mục con/tệp.txt"), "tệp con");
await expect("done", "move", "Thư mục", "absolute:" + external);
await absent("Thư mục");
assert.equal(await contents("Thư mục/Thư mục con/tệp.txt", external), "tệp con");
for (const [base, directory] of [[root, ""], [root, "Nơi đến"], [external, ""]]) {
  assert(!(await names(directory, base)).some((name) => name.startsWith(".tigr-files-")));
}

console.log((linux ? "Debian" : "Windows") + ": operations, concurrent conflicts, ZIP validation and cross-volume move passed.");
