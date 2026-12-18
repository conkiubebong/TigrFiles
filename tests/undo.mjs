import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {mkdir, mkdtemp, readFile, readdir, rename, stat, utimes, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join, resolve} from "node:path";
import {promisify} from "node:util";

const exec = promisify(execFile);
const linux = process.platform === "linux";
const binary = process.env.TIGR_NATIVE_BIN;
assert(binary, "Set TIGR_NATIVE_BIN to the native launcher");
const root = await mkdtemp(resolve("out/history-fixture-"));
const options = {windowsHide: true, timeout: 65000};
const at = (name) => join(root, name);
const put = (name, text) => writeFile(at(name), text);
const get = (name) => readFile(at(name), "utf8");
const dir = (name) => mkdir(at(name));
const move = (from, to) => rename(at(from), at(to));
const native = (args, window = false) => linux && window
  ? exec("xvfb-run", ["-a", binary, ...args], options)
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
  await exec("touch", ["-r", at("nội dung.txt"), at("mtime-ref")], options);
  await put("nội dung.txt", "xyz");
  await exec("touch", ["-r", at("mtime-ref"), at("nội dung.txt")], options);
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

const discard = (target, proof) => operation("undo-output", target, "", proof);
const missing = (path) => assert.rejects(stat(at(path)), {code: "ENOENT"});
await dir("Kết quả");
await put("Tệp nguồn.txt", "ban đầu");
await put("Kết quả/Tệp nguồn.txt", "kết quả cũ");
guard = await recorded("copy", "Tệp nguồn.txt", "Kết quả", "", "keep");
const copied = "Kết quả/Tệp nguồn (2).txt";
assert.equal(await get(copied), "ban đầu");
assert.equal((await discard(copied, guard)).status, "done");
await missing(copied);
assert.equal(await get("Tệp nguồn.txt"), "ban đầu");
assert.equal(await get("Kết quả/Tệp nguồn.txt"), "kết quả cũ");

guard = await recorded("mkdir", "", "Kết quả", "Thư mục đã dùng");
await put("Kết quả/Thư mục đã dùng/giữ.txt", "nội dung mới");
failed = await discard("Kết quả/Thư mục đã dùng", guard);
assert.equal(failed.status, "error");
assert.match(failed.message, /đã thay đổi/);
assert.equal(await get("Kết quả/Thư mục đã dùng/giữ.txt"), "nội dung mới");
guard = await recorded("mkdir", "", "Kết quả", "Thư mục trống");
const attempts = await Promise.all([
  discard("Kết quả/Thư mục trống", guard),
  discard("Kết quả/Thư mục trống", guard)
]);
assert.deepEqual(attempts.map(result => result.status).sort(), ["done", "error"]);
await missing("Kết quả/Thư mục trống");

guard = await recorded("compress", "Tệp nguồn.txt", "Kết quả");
const archive = "Kết quả/Tệp nguồn.txt.zip";
const extracted = "Kết quả/Tệp nguồn.txt";
const extract = await operation("extract", archive, "Kết quả", "", "keep");
assert.equal(extract.status, "done", extract.message);
assert.match(extract.guard, /^[0-9a-f]{64}$/);
const output = "Kết quả/Tệp nguồn.txt (2)";
assert.equal(await get(output + "/Tệp nguồn.txt"), "ban đầu");
assert.equal((await discard(output, extract.guard)).status, "done");
await missing(output);
assert.equal(await get(extracted), "kết quả cũ");
assert((await stat(at(archive))).isFile());
assert.equal((await discard(archive, guard)).status, "done");
await missing(archive);
assert.equal(await get("Tệp nguồn.txt"), "ban đầu");
assert(!(await readdir(at("Kết quả"))).some(name => name.startsWith(".tigr-files-")));

const secondVolume = await mkdtemp(join(process.env.TIGR_TEST_OTHER_VOLUME ?? (linux ? "/dev/shm" : tmpdir()), "tigr-undo-cross-"));
assert.notEqual((await stat(root)).dev, (await stat(secondVolume)).dev, "Use distinct source and destination volumes");
await dir("Qua ổ");
await put("Qua ổ/Đọc lại.txt", "Tệp Unicode di chuyển qua ổ");
await mkdir(join(secondVolume, "Qua ổ"));
const cross = await operation("move", "Qua ổ", "absolute:" + secondVolume, "", "keep");
assert.equal(cross.status, "done", cross.message);
assert.match(cross.guard, /^[0-9a-f]{64}$/);
assert.equal(cross.path, join(secondVolume, "Qua ổ (2)"));
await missing("Qua ổ");
const crossFile = join(cross.path, "Đọc lại.txt");
await dir("Qua ổ");
await put("Qua ổ/Mục mới.txt", "đã có đích");
failed = await operation("undo", cross.path, "Qua ổ", cross.guard);
assert.equal(failed.status, "error");
assert.match(failed.message, /Tên gốc/);
assert.equal(await get("Qua ổ/Mục mới.txt"), "đã có đích");
assert.equal(await readFile(crossFile, "utf8"), "Tệp Unicode di chuyển qua ổ");
await move("Qua ổ", "Giữ mục mới");

const crossAttempts = await Promise.all([
  operation("undo", cross.path, "Qua ổ", cross.guard),
  operation("undo", cross.path, "Qua ổ", cross.guard)
]);
assert.deepEqual(crossAttempts.map(result => result.status).sort(), ["done", "error"]);
await assert.rejects(stat(cross.path), {code: "ENOENT"});
assert.equal(await get("Qua ổ/Đọc lại.txt"), "Tệp Unicode di chuyển qua ổ");
assert.equal(await get("Giữ mục mới/Mục mới.txt"), "đã có đích");
assert((await stat(join(secondVolume, "Qua ổ"))).isDirectory());

await put("Đã sửa.txt", "trước khi di chuyển");
const changed = await operation("move", "Đã sửa.txt", "absolute:" + secondVolume);
assert.equal(changed.status, "done", changed.message);
assert.match(changed.guard, /^[0-9a-f]{64}$/);
await writeFile(changed.path, "sau khi di chuyển");
failed = await operation("undo", changed.path, "Đã sửa.txt", changed.guard);
assert.equal(failed.status, "error");
assert.match(failed.message, /đã thay đổi/);
assert.equal(await readFile(changed.path, "utf8"), "sau khi di chuyển");
await missing("Đã sửa.txt");
assert(!(await readdir(secondVolume)).some(name => name.startsWith(".tigr-files-")));

await put("a.md", "A");
await put("b.md", "B");
for (const phase of ["write", "read"]) {
  const {stdout, stderr} = await native([root, "--smoke-history-" + phase, at("history"), at("state")], true);
  assert.match(stdout, /file operation history and guarded undo passed/, stderr);
}
assert.equal(await get("a.md"), "A");
assert.equal(await get("b.md"), "B");
console.log((linux ? "Debian" : "Windows") + ": no-overwrite undo, guarded outputs, same-volume and cross-volume reversal, and persisted native history passed.");
console.log("Framebuffer captures: " + root);
