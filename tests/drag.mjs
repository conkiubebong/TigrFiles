import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {mkdir, mkdtemp, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {promisify} from "node:util";

const exec = promisify(execFile);
const linux = process.argv[2] === "debian";
const binary = process.env.TIGR_NATIVE_BIN;
assert(binary, "Set TIGR_NATIVE_BIN to the native launcher");
const local = await mkdtemp(resolve("out/drag-fixture-"));
const fixture = join(local, "workspace");
for (const folder of ["Nguồn/Nhánh", "Đích"]) {
  await mkdir(join(fixture, folder), {recursive: true});
}
for (const [name, data] of [
  ["Nguồn/01 - Danh sách.txt", "first"],
  ["Nguồn/02 - Cùng tên.txt", "incoming"],
  ["Nguồn/03 - Hủy.txt", "cancelled"],
  ["Nguồn/04 - Qua tab.txt", "tab"],
  ["Nguồn/05 - Qua ghim.txt", "pin"],
  ["Đích/02 - Cùng tên.txt", "original"]
]) {
  await writeFile(join(fixture, name), data);
}
const wsl = ["-d", "Debian", "--exec"];
const options = {windowsHide: true, timeout: 60000};
const translate = async (path) => (await exec("wsl.exe", [...wsl, "wslpath", "-a", path], options)).stdout.trim();
let root = fixture;
let output = local;
if (linux) {
  root = (await exec("wsl.exe", [...wsl, "mktemp", "-d"], options)).stdout.trim();
  await exec("wsl.exe", [...wsl, "cp", "-a", (await translate(fixture)) + "/.", root], options);
  output = await translate(local);
}
const args = [root, "--smoke-drag", output + "/files"];
const {stdout, stderr} = linux
  ? await exec("wsl.exe", [...wsl, "xvfb-run", "-a", binary, ...args], options)
  : await exec(binary, args, options);
assert.match(stdout, /file drag, split destinations, conflict, Ctrl copy, Escape, column source, tab, pin and guarded undo passed/, stderr);
console.log((linux ? "Debian" : "Windows") + ": " + stdout.trim());
console.log("Framebuffer capture: " + local);
