import assert from "node:assert/strict";
import {execFile, spawn} from "node:child_process";
import {chmod, mkdir, mkdtemp, readFile, readdir, realpath, stat, unlink, utimes, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {setTimeout as pause} from "node:timers/promises";
import {promisify} from "node:util";

const exec = promisify(execFile);
const binary = process.env.TIGR_NATIVE_BIN;
assert(binary, "Set TIGR_NATIVE_BIN to the extracted native launcher");
const [helper, bridge] = process.argv.slice(2).map(path => resolve(path));
const windows = process.platform === "win32";
const qa = await mkdtemp(resolve(process.env.TIGR_TEST_VOLUME ?? "out", "thumbnail-cache-"));
await mkdir(join(qa,"workspace"));
const root = await realpath(join(qa,"workspace"));
const profile = join(qa,"profile");
const records = join(profile,"tigr-files","thumbnails-v1");
const env = {...process.env, LOCALAPPDATA:profile, XDG_CACHE_HOME:profile, XDG_STATE_HOME:profile, TIGR_FILES_LANGUAGE:"en"};
const image = "Tệp.gif";
const gif = Buffer.from("47494638396101000100800000ff000000000021f90400000000002c00000000010001000002024401003b","hex");
const changed = Buffer.from(gif);
changed[13] = 0;
changed[14] = 255;
const restored = Buffer.from(gif);
restored[13] = 0;
restored[15] = 255;
const older = new Date("2020-01-01T00:00:00.000Z");
const firstTime = new Date("2024-01-01T00:00:00.200Z");
const secondTime = new Date("2024-01-01T00:00:00.500Z");
await writeFile(join(root,image),gif);
await utimes(join(root,image),firstTime,firstTime);

async function thumbnail(path, mode = "cached-thumb", environment = env) {
  const {stdout, stderr} = await exec(binary,["--preview-worker",root,path,"",mode],{
    env:environment, encoding:"buffer", windowsHide:true, timeout:12000,
  });
  assert.equal(stderr.length,0,stderr.toString());
  return stdout;
}

async function slots() {
  const shards = await readdir(records,{withFileTypes:true});
  const result = [];
  for (const shard of shards.filter(entry => entry.isDirectory())) {
    const directory = join(records,shard.name);
    for (const item of await readdir(directory)) if (item.endsWith(".thumb")) result.push(join(directory,item));
  }
  return result;
}

const packet = await thumbnail(image,"thumb");
assert.equal(packet[0],2);
assert.equal(packet.length,9);
await assert.rejects(stat(records),{code:"ENOENT"});
assert.deepEqual(await thumbnail(image),packet);
const files = await slots();
assert.equal(files.length,1);
const [slot] = files;
if (!windows) assert.equal((await stat(slot)).mode & 0o777,0o600);
const record = await readFile(slot);
await utimes(slot,older,older);
assert.deepEqual(await thumbnail(image),packet);
assert.equal((await stat(slot)).mtimeMs,older.getTime(),"A fresh process should reuse the record without writing it");

const damaged = Buffer.from(record);
damaged[damaged.length-1] ^= 0x80;
await writeFile(slot,damaged);
assert.deepEqual(await thumbnail(image),packet);
assert.deepEqual(await readFile(slot),record);

const before = await stat(join(root,image));
await writeFile(join(root,image),changed);
await utimes(join(root,image),secondTime,secondTime);
const after = await stat(join(root,image));
assert.equal(before.size,after.size);
assert.equal(Math.floor(before.mtimeMs/1000),Math.floor(after.mtimeMs/1000));
const changedImage = await thumbnail(image,"thumb");
assert.notDeepEqual(changedImage,packet);
const parallel = await Promise.all([thumbnail(image),thumbnail(image)]);
assert(parallel.every(value => value.equals(changedImage)));
assert.deepEqual(await slots(),[slot]);

const preservedBefore = await stat(join(root,image),{bigint:true});
await writeFile(join(root,image),restored);
await utimes(join(root,image),secondTime,secondTime);
const preservedAfter = await stat(join(root,image),{bigint:true});
assert.equal(preservedAfter.mtimeNs,preservedBefore.mtimeNs);
assert.equal(preservedAfter.size,preservedBefore.size);
assert.equal(preservedAfter.ino,preservedBefore.ino);
assert.equal(preservedAfter.dev,preservedBefore.dev);
const current = await thumbnail(image,"thumb");
assert.notDeepEqual(current,changedImage);
assert.deepEqual(await thumbnail(image),current,"An in-place edit with the same write time must invalidate old pixels");
if (!windows && process.getuid() !== 0) {
  await chmod(join(root,image),0o000);
  try {
    assert.equal((await thumbnail(image)).length,0,"Cached pixels require read access to the current file");
  } finally {
    await chmod(join(root,image),0o600);
  }
  assert.deepEqual(await thumbnail(image),current);
}
if (windows && process.env.TIGR_TEST_WINDOWS_ACL === "1") {
  const {stdout:identity} = await exec("whoami.exe",["/user","/fo","csv","/nh"],{windowsHide:true});
  const sid = identity.match(/S-1-(?:\d+-)*\d+/)?.[0];
  assert(sid,"The test account must have a SID");
  const target = join(root,image);
  await exec("icacls.exe",[target,"/deny",`*${sid}:(RD)`],{windowsHide:true});
  try {
    assert.equal((await thumbnail(image)).length,0,"Cached pixels require read access to the current file");
  } finally {
    await exec("icacls.exe",[target,"/remove:d",`*${sid}`],{windowsHide:true});
  }
  assert.deepEqual(await thumbnail(image),current);
  console.log("PASS thumbnail cache withheld pixels while NTFS denied file data reads.");
}

function bucket(path) {
  let checksum = 0xffffffff;
  for (const octet of Buffer.from(windows ? path.toLowerCase() : path)) {
    checksum ^= octet;
    for (let bit = 0; bit < 8; ++bit) checksum = (checksum >>> 1) ^ ((checksum & 1) ? 0xedb88320 : 0);
  }
  return (checksum ^ 0xffffffff) & 255;
}
const targetBucket = bucket(join(root,image));
const colliding = Array.from({length:2048},(_,i) => `other-${i}.gif`).find(name => bucket(join(root,name)) === targetBucket);
assert(colliding,"A test path must map to the same bounded slot");
await writeFile(join(root,colliding),gif);
assert.deepEqual(await thumbnail(colliding),packet);
assert.deepEqual(await slots(),[slot]);
assert.deepEqual(await thumbnail(image),current);
assert.deepEqual(await slots(),[slot]);
await unlink(join(root,colliding));

await writeFile(join(root,"invalid.gif"),"Invalid image");
assert.equal((await thumbnail("invalid.gif")).length,0);
assert.deepEqual(await slots(),[slot]);
assert.equal((await thumbnail("../outside.gif")).length,0);
assert.deepEqual(await slots(),[slot]);
const blocked = join(qa,"cache-is-a-file");
await writeFile(blocked,"unavailable cache directory");
assert.deepEqual(await thumbnail(image,"cached-thumb",{...env,XDG_CACHE_HOME:blocked,LOCALAPPDATA:blocked}),current);

async function inspect(port,token) {
  const peer = spawn(process.execPath,[bridge,port,token],{windowsHide:true,stdio:["pipe","pipe","ignore"]});
  let result = "";
  peer.stdout.on("data",chunk => result += chunk);
  const exited = new Promise(resolve => peer.on("close",resolve));
  peer.stdin.end(JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"ui.inspect_tree",arguments:{}}})+"\n");
  assert.equal(await exited,0);
  const reply = JSON.parse(result.trim());
  assert(!reply.result.isError,JSON.stringify(reply.result));
  return JSON.parse(reply.result.content[0].text).widgets;
}

async function until(get,ready) {
  for (let i = 0; i < 28; ++i) {
    const value = await get();
    const match = ready(value);
    if (match) return match;
    await pause(125);
  }
  throw Error("Native thumbnail did not reach the expected state");
}

async function grid(onVisible = async () => {}) {
  let log = "";
  const app = spawn(binary,[root,"--inspect","0"],{env,windowsHide:true,stdio:["ignore","pipe","inherit"]});
  app.stdout.on("data",data => log += data);
  try {
    const [,port,token] = await until(() => log,text => text.match(/Inspector port (\d+) token ([a-f0-9]+)/));
    const window = windows ? String(app.pid) : (await exec(helper,["0","id","0","0"],{timeout:7000})).stdout.trim();
    const widgets = () => inspect(port,token);
    async function input(action,x=0,y=0) {
      const args = [window,action,String(x),String(y)];
      if (windows) await exec("powershell.exe",["-NoProfile","-ExecutionPolicy","Bypass","-File",helper,...args],{windowsHide:true});
      else await exec(helper,args,{timeout:7000});
    }
    async function hit(label) {
      const item = await until(widgets,items => items.find(item => item.enabled && item.label === label));
      await input("click",item.x+Math.floor(item.w/2),item.y+Math.floor(item.h/2));
    }
    await hit("Workspace root");
    await hit("Grid");
    await until(widgets,items => items.find(item => item.label===image && item.state?.thumbnail_width===1 && item.state?.thumbnail_height===1));
    await onVisible();
    await input("close");
    await until(() => app.exitCode,code => code === 0);
  } finally {
    if (app.exitCode === null) app.kill();
  }
}

if (helper && bridge) {
  await utimes(slot,older,older);
  await grid();
  assert.equal((await stat(slot)).mtimeMs,older.getTime(),"The native Grid should reuse the persistent record");
  await grid(async () => {
    assert.equal((await stat(slot)).mtimeMs,older.getTime(),"Reopening the native Grid should keep the persistent record");
    await writeFile(join(root,image),gif);
    await utimes(join(root,image),secondTime,secondTime);
    await until(() => readFile(slot),data => data.subarray(-packet.length).equals(packet));
  });
  console.log("PASS native Grid reopened cached pixels via MCP and refreshed them after an external edit.");
}
console.log("PASS thumbnail cache hit, preserved-date refresh, corruption, slot collision, concurrent writers, and unavailable-cache fallback.");
