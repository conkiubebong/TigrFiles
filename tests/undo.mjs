import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {mkdir, mkdtemp, readFile, rename, stat, utimes, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {promisify} from "node:util";

const exec = promisify(execFile);
const linux = process.argv[2] === "debian";
const binary = process.env.TIGR_NATIVE_BIN;
assert(binary, "Set TIGR_NATIVE_BIN to the native launcher");
const local = await mkdtemp(resolve("out/history-fixture-"));
const distro = ["-d", "Debian", "--exec"];
const options = {windowsHide: true, timeout: 65000};
const wsl = async (...args) => (await exec("wsl.exe", [...distro, ...args], options)).stdout;
const output = linux ? (await wsl("wslpath", "-a", local)).trim() : local;
const root = linux ? (await wsl("mktemp", "-d")).trim() : local;
const at = (name) => linux ? root + "/" + name : join(root, name);
const put = async (name, text) => linux
  ? wsl("sh", "-c", 'printf %s "$1" > "$2"', "tigr-fixture", text, at(name))
  : writeFile(at(name), text);
const get = async (name) => linux ? wsl("cat", "--", at(name)) : readFile(at(name), "utf8");
const dir = async (name) => linux ? wsl("mkdir", "--", at(name)) : mkdir(at(name));
const move = async (from, to) => linux ? wsl("mv", "--", at(from), at(to)) : rename(at(from), at(to));
const native = async (args, window = false) => linux
  ? exec("wsl.exe", [...distro, ...(window ? ["xvfb-run", "-a"] : []), binary, ...args], options)
  : exec(binary, args, options);

async function operation(verb, source, destination = "", name = "", policy = "ask") {
  const {stdout, stderr} = await native(["--file-op-framed", root, verb, source, destination, name, policy]);
  assert.equal(stderr, "");
  const [status, path, message, guard] = stdout.replace(/\r\n/g, "\n").split("\n");
  return {status, path: Buffer.from(path, "hex").toString(), message: Buffer.from(message, "hex").toString(), guard};
}
async function recorded(verb, ...args) {
  const result = await operation(verb, ...args);
  assert.equal(result.status, "done", result.message);
  assert.match(result.guard, /^[0-9a-f]{64}$/);
  return result.guard;
}

await put("gốc.md", "ban đầu");
let guard = await recorded("rename", "gốc.md", "", "đã đổi.md");
await put("gốc.md", "mục mới");
let failed = await operation("undo", "đã đổi.md", "gốc.md", guard);
assert.equal(failed.status, "error");
assert.match(failed.message, /Tên gốc/);
assert.equal(await get("gốc.md"), "mục mới");
await move("gốc.md", "giữ lại.md");
assert.equal((await operation("undo", "đã đổi.md", "gốc.md", guard)).status, "done");
assert.equal(await get("gốc.md"), "ban đầu");

await put("gốc.txt", "abc");
guard = await recorded("rename", "gốc.txt", "", "nội dung.txt");
if (linux) {
  await wsl("touch", "-r", at("nội dung.txt"), at("mtime-ref"));
  await put("nội dung.txt", "xyz");
  await wsl("touch", "-r", at("mtime-ref"), at("nội dung.txt"));
} else {
  const times = await stat(at("nội dung.txt"));
  await put("nội dung.txt", "xyz");
  await utimes(at("nội dung.txt"), times.atime, times.mtime);
}
failed = await operation("undo", "nội dung.txt", "gốc.txt", guard);
assert.equal(failed.status, "error");
assert.match(failed.message, /đã thay đổi/);
assert.equal(await get("nội dung.txt"), "xyz");

await put("đầu.txt", "dữ liệu");
guard = await recorded("rename", "đầu.txt", "", "mới.txt");
await move("mới.txt", "cùng nội dung.txt");
await put("mới.txt", "dữ liệu");
assert.equal((await operation("undo", "mới.txt", "đầu.txt", guard)).status, "error");
assert.equal(await get("mới.txt"), "dữ liệu");

await dir("Tài liệu");
await put("Tài liệu/đọc.txt", "tệp con");
await dir("Đích");
guard = await recorded("move", "Tài liệu", "Đích");
let invalid = await operation("undo", "Đích/Tài liệu", "../Tài liệu", guard);
assert.equal(invalid.status, "error");
await put("Đích/Tài liệu/đọc.txt", "đã sửa");
assert.equal((await operation("undo", "Đích/Tài liệu", "Tài liệu", guard)).status, "error");
assert.equal(await get("Đích/Tài liệu/đọc.txt"), "đã sửa");
guard = await recorded("move", "Đích/Tài liệu", "");
assert.equal((await operation("undo", "Tài liệu", "Đích/Tài liệu", guard)).status, "done");
assert.equal(await get("Đích/Tài liệu/đọc.txt"), "đã sửa");

await put("song song.txt", "song song");
guard = await recorded("rename", "song song.txt", "", "đua.txt");
const competing = await Promise.all([
  operation("undo", "đua.txt", "song song.txt", guard),
  operation("undo", "đua.txt", "song song.txt", guard)
]);
assert.deepEqual(competing.map(result => result.status).sort(), ["done", "error"]);
assert.equal(await get("song song.txt"), "song song");

await put("a.md", "A");
await put("b.md", "B");
for (const phase of ["write", "read"]) {
  const {stdout, stderr} = await native([root, "--smoke-history-" + phase, output + "/history", output + "/state"], true);
  assert.match(stdout, /file operation history and guarded undo passed/, stderr);
}
assert.equal(await get("a.md"), "A");
assert.equal(await get("b.md"), "B");
console.log((linux ? "Debian" : "Windows") + ": no-overwrite undo, modified/replaced items, verified directory reversal and native history across launches passed.");
console.log("Framebuffer captures: " + local);
