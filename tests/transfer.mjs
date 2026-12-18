import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {createHash} from "node:crypto";
import {createReadStream} from "node:fs";
import {mkdir, mkdtemp, readFile, stat, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join, resolve} from "node:path";
import {promisify} from "node:util";

const exec = promisify(execFile);
const binary = process.env.TIGR_NATIVE_BIN;
assert(binary, "Set TIGR_NATIVE_BIN to the extracted native launcher");
const linux = process.platform === "linux";
const root = await mkdtemp(resolve("out/transfer-"));
const outside = await mkdtemp(join(linux ? "/dev/shm" : tmpdir(), "tigr-transfer-"));
assert.notEqual((await stat(root)).dev, (await stat(outside)).dev, "The move must cross filesystem devices");
const firstSize = 8 * 1024 * 1024;
const totalSize = firstSize + 4242;

async function tree(name) {
  const path = join(root, name);
  await mkdir(path);
  await writeFile(join(path, "A ghi chú.bin"), Buffer.alloc(firstSize, 0x53), {mode: 0o640});
  await writeFile(join(path, "B dữ liệu.txt"), Buffer.alloc(4242, 0xc7));
  return path;
}

async function hash(path) {
  const result = createHash("sha256");
  for await (const data of createReadStream(path)) result.update(data);
  return result.digest("hex");
}

async function transfer(verb, name, to, policy = "ask", entry = "--file-op-transfer") {
  const {stdout, stderr} = await exec(binary, [entry, root, verb, name, to, "", policy], {
    windowsHide: true, timeout: 45000
  });
  const [state, target, reason] = stdout.split(/\r?\n/);
  const samples = stderr.trim().split(/\r?\n/).filter(Boolean).map(line => {
    const match = /^file\|(\d+)\|(\d+)$/.exec(line);
    assert(match, line);
    return match.slice(1).map(Number);
  });
  return {state, target: Buffer.from(target, "hex").toString("utf8"), reason, samples};
}

function checkSamples(result) {
  assert.equal(result.state, "done", JSON.stringify(result));
  assert.deepEqual(result.samples[0], [0, totalSize]);
  assert(result.samples.some(([size]) => size > 0 && size < totalSize), JSON.stringify(result.samples));
  assert.deepEqual(result.samples.at(-1), [totalSize, totalSize]);
  for (let i = 1; i < result.samples.length; i++) {
    assert(result.samples[i][0] >= result.samples[i - 1][0], JSON.stringify(result.samples));
    assert.equal(result.samples[i][1], totalSize);
  }
}

const source = await tree("Nguồn");
const baseline = await hash(join(source, "A ghi chú.bin"));
const stream = Buffer.from("copy this Windows alternate stream");
let hasStream = false;
if (!linux) {
  try {
    await writeFile(join(source, "A ghi chú.bin:TransferQA"), stream);
    hasStream = true;
  } catch (error) {
    if (!["EINVAL", "ENOTSUP", "ENOSYS", "ENOENT"].includes(error.code)) throw error;
  }
}
await mkdir(join(root, "Đích", "Nguồn"), {recursive: true});
await writeFile(join(root, "Đích", "Nguồn", "giữ.txt"), "unchanged");
const collision = await transfer("copy", "Nguồn", "Đích");
assert.equal(collision.state, "conflict");
assert.deepEqual(collision.samples, []);
const copied = await transfer("copy", "Nguồn", "Đích", "keep");
checkSamples(copied);
assert.equal(await hash(join(copied.target, "A ghi chú.bin")), baseline);
if (linux) assert.equal((await stat(join(copied.target, "A ghi chú.bin"))).mode & 0o777, 0o640);
if (hasStream) assert.deepEqual(await readFile(join(copied.target, "A ghi chú.bin:TransferQA")), stream);
assert((await stat(join(root, "Đích", "Nguồn", "giữ.txt"))).isFile());

await tree("Di chuyển");
const moved = await transfer("move", "Di chuyển", "absolute:" + outside);
checkSamples(moved);
assert.equal(await hash(join(moved.target, "A ghi chú.bin")), baseline);
await assert.rejects(stat(join(root, "Di chuyển")), {code: "ENOENT"});

await writeFile(join(root, "Cùng ổ.txt"), "atomic rename");
const renamed = await transfer("move", "Cùng ổ.txt", "Đích");
assert.equal(renamed.state, "done");
assert.deepEqual(renamed.samples, []);
const legacy = await transfer("copy", "Nguồn", "Đích", "keep", "--file-op-framed");
assert.equal(legacy.state, "done");
assert.deepEqual(legacy.samples, []);
console.log("Copy and cross-volume move byte samples, collision policy, permissions and atomic rename passed");
