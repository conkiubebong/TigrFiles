import assert from "node:assert/strict";
import {execFile, spawn} from "node:child_process";
import {mkdir, mkdtemp, readFile, readdir, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {promisify} from "node:util";

const exec = promisify(execFile);
const linux = process.argv[2] === "debian";
const binary = process.env.TIGR_NATIVE_BIN;
assert(binary, "Set TIGR_NATIVE_BIN to the native launcher");
const local = await mkdtemp(resolve("out/archive-fixture-"));
const fixture = join(local, "workspace");
for (const folder of ["Một", "Hai", "Ảnh/Rỗng", "Đích", "Luồng", "Danh sách dài"]) {
  await mkdir(join(fixture, folder), {recursive: true});
}
for (const [name, content] of [
  ["Một/Báo cáo.txt", "một"],
  ["Hai/Báo cáo.txt", "hai"],
  ["Hai/Báo cáo (2).txt", "tên gốc"],
  ["Ảnh/Chú thích.txt", "ảnh"],
  ["Đích/Bộ ZIP.zip", "existing"],
  ["Luồng/01 - Ghi chú.txt", "first"],
  ["Luồng/02 - Bản đồ.txt", "second"],
  ["Luồng/Bộ hồ sơ.zip", "existing"],
  ["Luồng/C - Lỗi.zip", "bad zip"]
]) {
  await writeFile(join(fixture, name), content);
}

const longSelection = [];
for (let i = 0; i < 240; i++) {
  const name = "Danh sách dài/" + String(i).padStart(3, "0") + "-" + "a".repeat(130) + ".txt";
  longSelection.push(name);
  await writeFile(join(fixture, name), "");
}
assert(Buffer.byteLength(longSelection.join(" ")) > 32767);

const wsl = ["-d", "Debian", "--exec"];
const options = {windowsHide: true, timeout: 55000};
const translate = async (path) => (await exec("wsl.exe", [...wsl, "wslpath", "-a", path], options)).stdout.trim();
let root = fixture;
let capture = local;
if (linux) {
  root = (await exec("wsl.exe", [...wsl, "mktemp", "-d"], options)).stdout.trim();
  await exec("wsl.exe", [...wsl, "cp", "-a", (await translate(fixture)) + "/.", root], options);
  capture = await translate(local);
}
function create(paths, directory, name, policy = "ask") {
  const args = ["--zip-create", root, directory, name, policy];
  const input = paths.map(path => Buffer.from(path).toString("hex")).join("\n");
  return new Promise((done, fail) => {
    const child = linux ? spawn("wsl.exe", [...wsl, binary, ...args], options) : spawn(binary, args, options);
    let stdout = "", stderr = "";
    child.stdout.setEncoding("utf8").on("data", value => { stdout += value; });
    child.stderr.setEncoding("utf8").on("data", value => { stderr += value; });
    child.stdin.on("error", fail);
    child.on("error", fail);
    child.on("close", code => code === 0 ? done({state: stdout.trim().split(/\r?\n/)[0], stderr}) : fail(new Error(stdout + stderr)));
    child.stdin.end(input);
  });
}
async function read(path) {
  if (linux) return (await exec("wsl.exe", [...wsl, "cat", root + "/" + path], options)).stdout;
  return readFile(join(root, path), "utf8");
}
const native = (args, gui = false) => linux
  ? exec("wsl.exe", [...wsl, ...(gui ? ["xvfb-run", "-a"] : []), binary, ...args], options)
  : exec(binary, args, options);

const selected = [
  "Một/Báo cáo.txt", "Hai/Báo cáo.txt", "Hai/Báo cáo (2).txt",
  "Ảnh/Chú thích.txt", "Ảnh", "Một/Báo cáo.txt"
];
assert.equal((await create(selected, "Đích", "Bộ ZIP.zip")).state, "conflict");
assert.equal(await read("Đích/Bộ ZIP.zip"), "existing");
const packed = await create(selected, "Đích", "Bộ ZIP.zip", "keep");
assert.equal(packed.state, "done");
const bytes = Buffer.byteLength("mộthaitên gốcảnh");
assert.match(packed.stderr, new RegExp(`zip\\|6\\|${bytes}\\r?\\n$`));
const unpacked = await native(["--file-op", root, "extract", "Đích/Bộ ZIP (2).zip", "Đích", "", "ask"]);
assert.match(unpacked.stdout, /^done/, unpacked.stderr);
const directory = "Đích/Bộ ZIP (2)";
for (const [name, data] of [
  ["Báo cáo.txt", "một"], ["Báo cáo (2).txt", "tên gốc"], ["Báo cáo (3).txt", "hai"], ["Ảnh/Chú thích.txt", "ảnh"]
]) {
  assert.equal(await read(directory + "/" + name), data);
}
if (linux) await exec("wsl.exe", [...wsl, "test", "-d", root + "/" + directory + "/Ảnh/Rỗng"], options);
else assert.deepEqual(await readdir(join(root, directory, "Ảnh/Rỗng")), []);

assert.equal((await create(["Ảnh"], "Ảnh", "Vòng.zip")).state, "error");
assert.equal((await create(["../outside"], "Đích", "Vượt.zip")).state, "error");
assert.equal((await create(["Ảnh"], "Đích", "../Vượt.zip")).state, "error");
if (!linux) assert.deepEqual((await readdir(join(root, "Đích"))).sort(), ["Bộ ZIP (2)", "Bộ ZIP (2).zip", "Bộ ZIP.zip"].sort());

const boundedInput = await create(longSelection, "Đích", "Danh sách.zip");
assert.equal(boundedInput.state, "done");
assert.match(boundedInput.stderr, /zip\|240\|0\r?\n$/);

const concurrent = await Promise.all([
  create(["Một/Báo cáo.txt"], "Đích", "Tranh.zip"),
  create(["Hai/Báo cáo.txt"], "Đích", "Tranh.zip")
]);
assert.deepEqual(concurrent.map(x => x.state).sort(), ["conflict", "done"]);

assert.equal((await create(["Luồng/01 - Ghi chú.txt"], "Luồng", "A - Nguồn.zip")).state, "done");
assert.equal((await create(["Luồng/02 - Bản đồ.txt"], "Luồng", "B - Nguồn.zip")).state, "done");
const replay = await native([root, "--smoke-archive", capture + "/archive"], true);
assert.match(replay.stdout, /archive selection, custom name, conflict and batch extraction passed/, replay.stderr);
const guiArchive = await native(["--file-op", root, "extract", "Luồng/Bộ hồ sơ (2).zip", "Đích", "", "ask"]);
assert.match(guiArchive.stdout, /^done/);
assert.equal(await read("Đích/Bộ hồ sơ (2)/01 - Ghi chú.txt"), "first");
assert.equal(await read("Đích/Bộ hồ sơ (2)/02 - Bản đồ.txt"), "second");
console.log((linux ? "Debian" : "Windows") + ": multi-item ZIP, byte counts, duplicate names, source boundaries, parallel publish and native batch extraction passed.");
console.log("Framebuffer capture: " + local);
