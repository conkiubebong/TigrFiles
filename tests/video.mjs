import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {copyFile, mkdtemp, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {promisify} from "node:util";

const binary = process.env.TIGR_NATIVE_BIN;
assert(binary, "Set TIGR_NATIVE_BIN to the native launcher with libmpv available");
const root = await mkdtemp(resolve("out/video-fixture-"));
await copyFile("tests/fixtures/media/motion.mp4", join(root, "Video thử.mp4"));
await writeFile(join(root, "đọc.txt"), "Kiểm tra dừng video khi chọn tệp khác.");

const exec = promisify(execFile);
const args = [root, "--smoke-video", join(root, "video")];
const options = {windowsHide: true, timeout: 90000};
const {stdout, stderr} = process.platform === "linux"
  ? await exec("xvfb-run", ["-a", binary, ...args], options)
  : await exec(binary, args, options);
assert.match(stdout, /video frames, pause, seek, mute and selection cleanup passed/, stderr);
console.log(stdout.trim());
