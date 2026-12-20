import assert from "node:assert/strict";
import {execFile, spawn} from "node:child_process";
import {mkdirSync} from "node:fs";
import {mkdir, mkdtemp, open, readdir, truncate, writeFile, readFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {promisify} from "node:util";
import {fixtureCrc32} from "./zip-fixture.mjs";

const exec = promisify(execFile);
const linux = process.platform === "linux";
const binary = process.env.TIGR_NATIVE_BIN;
assert(binary, "Set TIGR_NATIVE_BIN to the native launcher");
const local = await mkdtemp(resolve("out/archive-control-"));
const fixture = join(local, "workspace");
const source = join(fixture, "Luồng");
const target = join(fixture, "Đích");
for (const folder of [source, join(target, "large")]) await mkdir(folder, {recursive: true});
const bytes = 64 * 1024 * 1024;
await writeFile(join(source, "large.dat"), "");
await truncate(join(source, "large.dat"), bytes);
await writeFile(join(target, "Báo cáo.zip"), "keep archive");
await writeFile(join(target, "large/keep.txt"), "keep folder");

async function stored(path, name, data) {
  const filename = Buffer.from(name);
  const header = Buffer.alloc(30);
  const central = Buffer.alloc(46);
  const end = Buffer.alloc(22);
  header.writeUInt32LE(0x04034b50);
  central.writeUInt32LE(0x02014b50);
  end.writeUInt32LE(0x06054b50);
  central.writeUInt16LE(20, 4);
  const crc = fixtureCrc32(data);
  for (const [block, offset] of [[header, 4], [central, 6]]) {
    block.writeUInt16LE(20, offset);
    block.writeUInt16LE(0x800, offset + 2);
    block.writeUInt32LE(crc, offset + 10);
    block.writeUInt32LE(data.length, offset + 14);
    block.writeUInt32LE(data.length, offset + 18);
    block.writeUInt16LE(filename.length, offset + 22);
  }
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + filename.length, 12);
  end.writeUInt32LE(header.length + filename.length + data.length, 16);
  const file = await open(path, "w");
  try {
    for (const part of [header, filename, data, central, filename, end]) await file.writeFile(part);
  } finally {
    await file.close();
  }
}
await stored(join(source, "large.zip"), "Thư mục/Đầu ra.dat", Buffer.alloc(bytes));
await stored(join(source, "small.zip"), "thử.txt", Buffer.from("done"));

const options = {env: {...process.env, TIGR_FILES_LANGUAGE: "vi"}, windowsHide: true, timeout: 70000};
const root = fixture;

async function worker(args, {input = "", cancel = false, before = false} = {}) {
  const control = await mkdtemp(join(local, "control-"));
  const marker = join(control, "decision");
  if (before) mkdirSync(marker);
  const request = [...args, control];
  return new Promise((done, fail) => {
    const child = spawn(binary, request, options);
    let stdout = "", pending = "", marked = before, markError;
    const records = [];
    child.stdout.setEncoding("utf8").on("data", value => { stdout += value; });
    child.stderr.setEncoding("utf8").on("data", chunk => {
      pending += chunk;
      const lines = pending.split(/\r?\n/);
      pending = lines.pop();
      for (const line of lines) {
        const match = line.match(/^zip\|(\d+)\|(\d+)(?:\|(\d+))?$/);
        if (!match) continue;
        const sample = match.slice(1).map(Number);
        records.push(sample);
        if (cancel && !marked && sample[1] > 0 && sample[1] < bytes) {
          try {
            mkdirSync(marker);
            marked = true;
          } catch (error) {
            markError = error;
          }
        }
      }
    });
    child.on("error", fail);
    child.stdin.on("error", error => { if (error.code !== "EPIPE") fail(error); });
    child.on("close", code => code === 0 ? done({state: stdout.split(/\r?\n/)[0], records, marked, markError, marker}) : fail(new Error(stdout + pending)));
    child.stdin.end(input);
  });
}
const pack = ["--zip-create", root, "Đích", "Báo cáo.zip", "keep"];
const input = Buffer.from("Luồng/large.dat").toString("hex");
const preCancelled = await worker(pack, {input, before: true});
assert.equal(preCancelled.state, "cancelled");
const compress = await worker(pack, {input, cancel: true});
assert(compress.marked, compress.markError);
assert.equal(compress.state, "cancelled");
assert(compress.records.some(([, n]) => n > 0 && n < bytes));
const extraction = await worker(["--zip-extract", root, "Luồng/large.zip", "Đích", "keep"], {cancel: true});
assert(extraction.marked, extraction.markError);
assert.equal(extraction.state, "cancelled");
assert(extraction.records.some(([, n, total]) => n > 0 && n < bytes && total === bytes));

async function read(path) {
  return readFile(join(root, path), "utf8");
}
const list = await readdir(target);
assert.deepEqual(list.sort(), ["Báo cáo.zip", "large"].sort());
assert.equal(await read("Đích/Báo cáo.zip"), "keep archive");
assert.equal(await read("Đích/large/keep.txt"), "keep folder");

const completed = await worker(["--zip-extract", root, "Luồng/small.zip", "Đích", "ask"]);
assert.equal(completed.state, "done");
assert.deepEqual(completed.records.at(-1), [1, 4, 4]);
assert.throws(() => mkdirSync(completed.marker), {code: "EEXIST"});
assert.equal(await read("Đích/small/thử.txt"), "done");

const guiArgs = [root, "--smoke-archive-cancel", join(local, "cancel")];
const replay = linux
  ? await exec("xvfb-run", ["-a", binary, ...guiArgs], options)
  : await exec(binary, guiArgs, options);
assert.match(replay.stdout, /ZIP cancellation and extracted-byte progress passed/, replay.stderr);
console.log((linux ? "Debian" : "Windows") + ": pre-cancellation, active cancellation, atomic publication and byte progress passed.");
console.log("DaoMaiUI progress snapshot: " + join(local, "cancel.progress.json"));
