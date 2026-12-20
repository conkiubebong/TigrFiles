import assert from "node:assert/strict";
import {execFile, spawn} from "node:child_process";
import {mkdir, mkdtemp, readFile, readdir, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {promisify} from "node:util";
import {singleEntryZip} from "./zip-fixture.mjs";

const exec = promisify(execFile);
const binary = process.env.TIGR_NATIVE_BIN;
assert(binary, "Set TIGR_NATIVE_BIN to the native launcher");
const output = resolve(process.argv[2] ?? "out");
const windows = process.platform === "win32";
const fixture = await mkdtemp(join(output,"archive-zone-"));
const root = join(fixture,"workspace");
const destination = join(root,"Đích");
await mkdir(destination,{recursive:true});
const zone = Buffer.from("[ZoneTransfer]\r\nZoneId=3\r\nHostUrl=https://example.invalid/tigr.zip\r\n");
const data = Buffer.from("Dữ liệu thử nghiệm.\n");
const markerStream = ":Zone.Identifier";
const internet = Buffer.from("[ZoneTransfer]\r\nZoneId=3\r\n");
const restricted = Buffer.from("[ZoneTransfer]\r\nZoneId=4\r\n");
const note = "Ghi chú.txt";
const inner = singleEntryZip(note,data,{deflate:true});
const nested = "Phụ lục.zip";

async function archive(name, content, marker = zone) {
  const path = join(root,name);
  await writeFile(path,content);
  if (windows && marker !== null) await writeFile(path + markerStream, marker);
}

async function extract(relative, keep = false) {
  const control = await mkdtemp(join(fixture,"control-"));
  const reply = await exec(binary,["--zip-extract",root,relative,"Đích",keep ? "keep" : "ask",control],
    {windowsHide:true,timeout:40000,env:{...process.env,TIGR_FILES_LANGUAGE:"en"}});
  const [state,path,message] = reply.stdout.split(/\r?\n/);
  return {state,path:Buffer.from(path,"hex").toString(),message:Buffer.from(message,"hex").toString()};
}

async function checkFile(path, expected, marked = true) {
  assert.deepEqual(await readFile(path),expected);
  if (windows && marked) assert.deepEqual(await readFile(path + markerStream),zone);
  if (!windows || !marked) await assert.rejects(readFile(path + markerStream),{code:"ENOENT"});
}

async function pack(paths, name) {
  const control = await mkdtemp(join(fixture,"control-"));
  const args = ["--zip-create",root,"Đích",name,"ask",control];
  return new Promise((resolve,reject) => {
    const child = spawn(binary,args,{
      windowsHide:true,env:{...process.env,TIGR_FILES_LANGUAGE:"en"},
      stdio:["pipe","pipe","ignore"]
    });
    let reply = "";
    child.stdout.setEncoding("utf8").on("data",chunk => reply += chunk);
    child.on("error",reject);
    child.stdin.on("error",reject);
    child.on("exit",code => {
      if (code !== 0) reject(new Error(reply || "ZIP worker failed"));
    });
    child.on("close",code => {
      if (code === 0) {
        const [state,path,message] = reply.split(/\r?\n/);
        resolve({state,path:Buffer.from(path,"hex").toString(),message:Buffer.from(message,"hex").toString()});
      }
    });
    child.stdin.end(paths.map(path => Buffer.from(path).toString("hex")).join("\n"));
  });
}

async function zipMarker(path, mark) {
  if (windows && mark) assert.deepEqual(await readFile(path + markerStream),mark);
  else await assert.rejects(readFile(path + markerStream),{code:"ENOENT"});
}

const outer = singleEntryZip("Thư mục/" + nested,inner);
await archive("Nguồn.zip",outer);
await archive("Cục bộ.zip",inner,null);
await archive("Lỗi CRC.zip",singleEntryZip(note,data,{badCrc:true}));
await archive("Vượt.zip",singleEntryZip("../Nhầm.txt",data));
await archive("Luồng.zip",singleEntryZip(note + ":Zone.Identifier",Buffer.from("untrusted user content")));
if (windows) await archive("Dấu quá lớn.zip",inner,Buffer.alloc(65537,65));

const first = await extract("Nguồn.zip");
assert.equal(first.state,"done",first.message);
const nestedPath = join(first.path,"Thư mục",nested);
await checkFile(nestedPath,inner);
assert.equal((await extract("Nguồn.zip")).state,"conflict");
const kept = await extract("Nguồn.zip",true);
assert.equal(kept.state,"done",kept.message);
assert.notEqual(kept.path, first.path);
await checkFile(join(kept.path,"Thư mục",nested),inner);

const second = await extract("Đích/Nguồn/Thư mục/" + nested);
assert.equal(second.state,"done",second.message);
await checkFile(join(second.path,note),data);
const plain = await extract("Cục bộ.zip");
assert.equal(plain.state,"done",plain.message);
await checkFile(join(plain.path,note),data,false);

for (const name of ["Lỗi CRC.zip","Vượt.zip","Luồng.zip"]) {
  assert.equal((await extract(name)).state,"error",name);
}
if (windows) {
  const oversize = await extract("Dấu quá lớn.zip");
  assert.equal(oversize.state,"error",oversize.message);
  assert.match(oversize.message,/download mark exceeds/i);
}
assert.deepEqual((await readdir(destination)).sort(),["Cục bộ","Nguồn","Nguồn (2)","Phụ lục"].sort());
assert.deepEqual(await readFile(join(root,"Nguồn.zip")),outer);
if (windows) assert.deepEqual(await readFile(join(root,"Nguồn.zip") + markerStream),zone);
await mkdir(join(root,"Bản sao"));
const copied = await exec(binary,["--file-op-transfer",root,"copy","Nguồn.zip","Bản sao","","ask","standard"],
  {windowsHide:true,timeout:40000,env:{...process.env,TIGR_FILES_LANGUAGE:"en"}});
assert.match(copied.stdout,/^done\r?\n/);
await checkFile(join(root,"Bản sao","Nguồn.zip"),outer);

await mkdir(join(root,"Hồ sơ"));
await archive("Hồ sơ/thứ nhất.txt",data);
await archive("Hồ sơ/thứ hai.txt",data,Buffer.from("\ufeff[ZoneTransfer]\r\nZoneId=3\r\nHostUrl=https://example.invalid/another.zip\r\n"));
await archive("Hạn chế.txt",data,Buffer.from("[ZoneTransfer]\nZoneId=4\nHostUrl=https://example.invalid/restricted.zip\n"));
await archive("Nhãn lạ.txt",data,Buffer.from("[ZoneTransfer]\r\nZoneId=12\r\n"));
await archive("Tệp công việc.txt",data,null);
await archive("Cùng nguồn.txt",data);

for (const [sources,name,mark] of [
  [["Hồ sơ/thứ nhất.txt","Tệp công việc.txt"],"Một nguồn.zip",zone],
  [["Hồ sơ/thứ nhất.txt","Cùng nguồn.txt"],"Dấu giống nhau.zip",zone],
  [["Hồ sơ"],"Nhiều nguồn.zip",internet],
  [["Hồ sơ","Hạn chế.txt"],"Có nguồn hạn chế.zip",restricted],
  [["Nhãn lạ.txt"],"Nguồn chưa rõ.zip",restricted],
  [["Tệp công việc.txt"],"Tệp cục bộ.zip",null]
]) {
  const result = await pack(sources,name);
  assert.equal(result.state,"done",result.message);
  await zipMarker(result.path,mark);
}
const packedExtract = await extract("Đích/Nhiều nguồn.zip");
assert.equal(packedExtract.state,"done",packedExtract.message);
const generated = join(packedExtract.path,"Hồ sơ","thứ hai.txt");
assert.deepEqual(await readFile(generated),data);
await zipMarker(generated,internet);
if (windows) {
  await archive("Nguồn dấu quá lớn.txt",data,Buffer.alloc(65537,65));
  const refused = await pack(["Nguồn dấu quá lớn.txt"],"Từ chối.zip");
  assert.equal(refused.state,"error",refused.message);
  assert.match(refused.message,/download mark exceeds/i);
  await assert.rejects(readFile(join(destination,"Từ chối.zip")),{code:"ENOENT"});
}

await writeFile(join(output,"archive-zone-proof.json"),JSON.stringify({
  windowsZonePreserved:windows,
  ordinaryArchiveCopyPreservedOrigin:windows,
  reextractedNestedArchive:true,
  conflictPreservedAndKeepBoth:true,
  unmarkedArchiveStayedUnmarked:true,
  safetyRejections:{crc:true,traversal:true,streamName:true,oversizeZone:windows},
  onlyCompleteStagedOutputsPublished:true,
  newArchiveMarks:windows,
  identicalMarksKeptVerbatim:windows,
  oversizeSourceMarkRefused:windows,
  inheritedMarkFromPackThenExtract:windows
},null,2));
console.log((windows ? "Windows" : "Debian") + ": verified ZIP origin metadata, nested extraction, collision policies and rejected bad entries.");
