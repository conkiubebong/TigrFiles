import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {mkdir, mkdtemp, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {promisify} from "node:util";

const exec = promisify(execFile);
const linux = process.argv[2] === "debian";
const binary = process.env.TIGR_NATIVE_BIN;
assert(binary, "Set TIGR_NATIVE_BIN to the native launcher");
const local = await mkdtemp(resolve("out/batch-fixture-"));
const target = join(local, "Đích");
await mkdir(target);
for (const name of ["a", "b", "c", "d", "e"]) {
  await writeFile(join(local, name + ".md"), "nguồn " + name);
}
for (const name of ["a", "b"]) {
  await writeFile(join(target, name + ".md"), "đích " + name);
}

const distro = ["-d", "Debian", "--exec"];
const options = {windowsHide: true, timeout: 60000};
let root = local;
if (linux) {
  const translated = (await exec("wsl.exe", [...distro, "wslpath", "-a", local], options)).stdout.trim();
  root = (await exec("wsl.exe", [...distro, "mktemp", "-d"], options)).stdout.trim();
  await exec("wsl.exe", [...distro, "cp", "-a", translated + "/.", root], options);
}
const output = linux
  ? (await exec("wsl.exe", [...distro, "wslpath", "-a", local], options)).stdout.trim()
  : local;
const args = [root, "--smoke-batch", output + "/batch"];
const {stdout, stderr} = linux
  ? await exec("wsl.exe", [...distro, "xvfb-run", "-a", binary, ...args], options)
  : await exec(binary, args, options);
assert.match(stdout, /multi-select batch copy, collision choices, cut\/paste and stop passed/, stderr);
console.log((linux ? "Debian" : "Windows") + ": " + stdout.trim());
console.log("Framebuffer captures: " + local);
