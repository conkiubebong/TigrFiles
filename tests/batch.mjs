import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {mkdir, mkdtemp, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {promisify} from "node:util";

const exec = promisify(execFile);
const linux = process.platform === "linux";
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

const options = {env: {...process.env, TIGR_FILES_LANGUAGE: "vi"}, windowsHide: true, timeout: 60000};
const args = [local, "--smoke-batch", join(local, "batch")];
const {stdout, stderr} = linux
  ? await exec("xvfb-run", ["-a", binary, ...args], options)
  : await exec(binary, args, options);
assert.match(stdout, /multi-select batch copy, collision choices, cut\/paste and stop passed/, stderr);
console.log((linux ? "Debian" : "Windows") + ": " + stdout.trim());
console.log("Framebuffer captures: " + local);
