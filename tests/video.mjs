import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {copyFile, mkdir, mkdtemp, readFile, readdir, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {promisify} from "node:util";
import {singleEntryZip} from "./zip-fixture.mjs";

const binary = process.env.TIGR_NATIVE_BIN;
assert(binary, "Set TIGR_NATIVE_BIN to the native launcher with libmpv available");
const root = await mkdtemp(resolve(process.env.TIGR_TEST_VOLUME ?? "out", "video-fixture-"));
await copyFile("tests/fixtures/media/motion.mp4", join(root, "Video thử.mp4"));
await writeFile(join(root, "đọc.txt"), "Kiểm tra dừng video khi chọn tệp khác.");
await writeFile(join(root, "Lỗi.wav"), "Invalid audio fixture");

// A 24-second PCM stream with a low-amplitude tone and a known seek midpoint.
const rate = 8000;
const samples = rate * 24;
const audio = Buffer.alloc(44 + samples * 2);
audio.write("RIFF", 0);
audio.writeUInt32LE(audio.length - 8, 4);
audio.write("WAVEfmt ", 8);
audio.writeUInt32LE(16, 16);
audio.writeUInt16LE(1, 20);
audio.writeUInt16LE(1, 22);
audio.writeUInt32LE(rate, 24);
audio.writeUInt32LE(rate * 2, 28);
audio.writeUInt16LE(2, 32);
audio.writeUInt16LE(16, 34);
audio.write("data", 36);
audio.writeUInt32LE(samples * 2, 40);
for (let i = 0; i < samples; i++) {
  audio.writeInt16LE(Math.round(256 * Math.sin(i * 2 * Math.PI * 440 / rate)), 44 + i * 2);
}
await writeFile(join(root, "Âm thanh thử.wav"), audio);
const motion = await readFile("tests/fixtures/media/motion.mp4");
await writeFile(join(root, "Video trong ZIP.zip"), singleEntryZip("Phim/Cảnh phim.mp4", motion, {deflate: true}));
await writeFile(join(root, "Âm thanh trong ZIP.zip"), singleEntryZip("Bản thu.wav", audio));
await writeFile(join(root, "CRC.zip"), singleEntryZip("Sai mã.mp4", motion, {badCrc: true}));
await writeFile(join(root, "Giới hạn.zip"), singleEntryZip("Lớn.mp4", motion, {deflate: true, size: 512 * 1024 * 1024 + 1}));

const exec = promisify(execFile);
const args = [root, "--smoke-video", join(root, "video")];
const temp = join(root, "scratch");
await mkdir(temp);
const options = {
  windowsHide: true,
  timeout: 90000,
  env: {...process.env, TIGR_FILES_LANGUAGE: "vi", TMPDIR: temp, TEMP: temp, TMP: temp}
};
async function replay() {
  try {
    return process.platform === "linux"
      ? await exec("xvfb-run", ["-a", binary, ...args], options)
      : await exec(binary, args, options);
  } catch (error) {
    const details = await readFile(join(root, "video.error.txt"), "utf8").catch(() => "");
    if (details) console.error(details.trimEnd());
    throw error;
  }
}
const {stdout, stderr} = await replay();
assert.match(stdout, /video and audio playback on disk and in ZIP, seek, mute and selection cleanup passed/, stderr);
assert(!(await readdir(temp)).some(name => name.startsWith(".tigr-files-media-")), "staging data survived playback");
console.log(stdout.trim());
