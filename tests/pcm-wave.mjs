import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {mkdtemp, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {promisify} from "node:util";

const binary = process.env.TIGR_NATIVE_BIN;
assert(binary, "Set TIGR_NATIVE_BIN to the extracted native launcher");
const exec = promisify(execFile);
const root = await mkdtemp(resolve(process.env.TIGR_TEST_VOLUME ?? "out", "pcm-wave-"));
const wave = Buffer.alloc(48);
wave.write("RIFF", 0);
wave.writeUInt32LE(40, 4);
wave.write("WAVEfmt ", 8);
wave.writeUInt32LE(16, 16);
wave.writeUInt16LE(1, 20);
wave.writeUInt16LE(1, 22);
wave.writeUInt32LE(8000, 24);
wave.writeUInt32LE(16000, 28);
wave.writeUInt16LE(2, 32);
wave.writeUInt16LE(16, 34);
wave.write("data", 36);
wave.writeUInt32LE(4, 40);
wave.writeInt16LE(-2048, 44);
wave.writeInt16LE(1024, 46);

async function prepare(name, data) {
  const path = join(root, name);
  await writeFile(path, data);
  const {stdout, stderr} = await exec(binary, ["--pcm-wave", path], {
    encoding: "buffer", timeout: 15000, windowsHide: true
  });
  assert.equal(stderr.length, 0, stderr.toString());
  return stdout;
}

const packet = await prepare("âm thanh.wav", wave);
assert.equal(packet.readUInt32LE(0), 8000);
assert.equal(packet.readUInt32LE(4), 1);
assert.equal(packet.readUInt32LE(8), 2);
assert.deepEqual(packet.subarray(12), wave.subarray(44));
const unsupported = Buffer.from(wave);
unsupported.writeUInt16LE(3, 20); // Floating-point WAVE uses the fallback reader.
assert.equal((await prepare("other.wav", unsupported)).length, 0);
assert.equal((await prepare("truncated.wav", wave.subarray(0, 45))).length, 0);
console.log("DMIV PCM worker preserves signed samples and rejects unsupported or incomplete input.");
