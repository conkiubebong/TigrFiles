import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {mkdtemp, stat} from "node:fs/promises";
import {isAbsolute, join, resolve} from "node:path";
import {promisify} from "node:util";

const binary = process.env.TIGR_NATIVE_BIN;
const mount = process.env.TIGR_TEST_MOUNT;
assert(binary && mount && isAbsolute(mount), "Set TIGR_NATIVE_BIN and the absolute mounted volume path in TIGR_TEST_MOUNT");
assert((await stat(join(mount, "Kiểm tra ổ.txt"))).isFile(), "Put the marker file on the disposable test volume");
const root = await mkdtemp(resolve("out/mount-location-"));
const args = [root, "--smoke-mount", join(root, "mounted"), mount, join(root, "state")];
const exec = promisify(execFile);
const options = {windowsHide: true, timeout: 90000};
const {stdout, stderr} = process.platform === "linux"
  ? await exec("xvfb-run", ["-a", binary, ...args], options)
  : await exec(binary, args, options);
assert.match(stdout, /refreshed and opened a mounted volume from system shortcuts/, stderr);
console.log(stdout.trim());
