import assert from "node:assert/strict";
import {execFile, spawn} from "node:child_process";
import {createHash} from "node:crypto";
import {mkdir, mkdtemp, readFile, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {setTimeout as pause} from "node:timers/promises";
import {promisify} from "node:util";
import {deflateSync, gunzipSync} from "node:zlib";
import {fixtureCrc32, singleEntryZip} from "./zip-fixture.mjs";

const binary = process.env.TIGR_NATIVE_BIN;
assert(binary,"Set TIGR_NATIVE_BIN to the packaged executable");
const [helper,bridge] = process.argv.slice(2).map(path => resolve(path));
const windows = process.platform === "win32";
const exec = promisify(execFile);
const qa = await mkdtemp(resolve(process.env.TIGR_TEST_VOLUME ?? "out","animated-png-"));
const root = join(qa,"workspace");
await mkdir(root);
const env = {...process.env,TIGR_FILES_LANGUAGE:"en",LOCALAPPDATA:join(qa,"profile"),
  XDG_CACHE_HOME:join(qa,"profile"),XDG_STATE_HOME:join(qa,"profile")};

function words(...values) {
  const output = Buffer.alloc(values.length*4);
  values.forEach((value,index) => output.writeUInt32BE(value,index*4));
  return output;
}

function chunk(type, data = Buffer.alloc(0)) {
  const body = Buffer.concat([Buffer.from(type),data]);
  return Buffer.concat([words(data.length),body,words(fixtureCrc32(body))]);
}

function png(width,height,...chunks) {
  return Buffer.concat([Buffer.from("89504e470d0a1a0a","hex"),
    chunk("IHDR",Buffer.concat([words(width,height),Buffer.from([8,6,0,0,0])])),...chunks,chunk("IEND")]);
}

function control(sequence,width,height,x,y,numerator,denominator,dispose=0,blend=0) {
  const tail = Buffer.alloc(6);
  tail.writeUInt16BE(numerator);
  tail.writeUInt16BE(denominator,2);
  tail[4]=dispose;
  tail[5]=blend;
  return chunk("fcTL",Buffer.concat([words(sequence,width,height,x,y),tail]));
}

function compressed(...rgba) { return deflateSync(Buffer.from([0,...rgba.flat()])); }
function frame(sequence,...rgba) { return chunk("fdAT",Buffer.concat([words(sequence),compressed(...rgba)])); }

const red = [255,0,0,255], green = [0,255,0,255], blue = [0,0,255,128];
const transparent = [0,0,0,0];
const magenta = [255,0,255,255];
const base = chunk("IDAT",compressed(red,red));
const separatePoster = chunk("IDAT",compressed(magenta,magenta));
function animated(plays, sequence=4, declared=3, lastDelay=8) {
  return png(2,1,chunk("acTL",words(declared,plays)),control(0,2,1,0,0,8,10),base,
    control(1,1,1,1,0,80,0,1,1),frame(2,green),control(3,1,1,0,0,lastDelay,10),frame(sequence,blue));
}

const finite = animated(1), looping = animated(0);
const wide = 1100, tall = 1000;
const oversizedCycle = png(wide,tall,chunk("acTL",words(2,1)),control(0,wide,tall,0,0,8,10),
  chunk("IDAT",deflateSync(Buffer.alloc((wide*4+1)*tall))),control(1,1,1,0,0,8,10),frame(2,red));
const assets = {
  "Động.png":looping,
  "Một lượt.apng":finite,
  "Tĩnh.png":png(2,1,separatePoster),
  "Tách ảnh bìa.apng":png(2,1,chunk("acTL",words(1,1)),separatePoster,control(0,1,1,1,0,1,100),frame(1,blue)),
  "Sai thứ tự.apng":animated(1,5),
  "Quá nhiều khung.apng":animated(1,4,241),
  "Quá nhiều pixel.apng":oversizedCycle,
  "Tệp nén.zip":singleEntryZip("Ảnh/Trong ZIP.apng",finite,{deflate:true}),
  "Sai CRC.zip":singleEntryZip("Ảnh/Trong ZIP.apng",finite,{badCrc:true}),
};
await Promise.all(Object.entries(assets).map(([name,data]) => writeFile(join(root,name),data)));

async function preview(name,mode="animation",member="") {
  const {stdout,stderr} = await exec(binary,["--preview-worker",root,name,member,mode],{
    env,encoding:"buffer",windowsHide:true,timeout:12000,
  });
  assert.equal(stderr.length,0,stderr.toString());
  return stdout;
}

function bgra(rgba) { return [rgba[2],rgba[1],rgba[0],rgba[3]]; }
function still(packet,left,right) {
  assert.deepEqual(packet,Buffer.from([2,2,0,1,0,...bgra(left),...bgra(right)]));
}
function cycle(packet,plays) {
  assert.deepEqual([...packet.subarray(0,7)],[4,2,0,1,0,3,0]);
  assert.equal(packet.readUInt32LE(7),plays);
  assert.equal(packet.length,47);
  for (const [i,rgba] of [[red,red],[red,green],[blue,transparent]].entries()) {
    const at = 11+i*12;
    assert.equal(packet.readUInt32LE(at),800);
    assert.deepEqual([...packet.subarray(at+4,at+12)],rgba.flatMap(bgra));
  }
}

cycle(await preview("Động.png"),0);
cycle(await preview("Một lượt.apng"),1);
cycle(await preview("Tệp nén.zip","animation","Ảnh/Trong ZIP.apng"),1);
assert.equal((await preview("Sai CRC.zip","animation","Ảnh/Trong ZIP.apng"))[0],1);
still(await preview("Một lượt.apng","thumb"),red,red);
still(await preview("Một lượt.apng","cached-thumb"),red,red);
still(await preview("Tách ảnh bìa.apng","thumb"),magenta,magenta);
still(await preview("Tách ảnh bìa.apng"),transparent,blue);
still(await preview("Tĩnh.png"),magenta,magenta);
still(await preview("Sai thứ tự.apng"),red,red);
still(await preview("Quá nhiều khung.apng"),red,red);
const limited = await preview("Quá nhiều pixel.apng");
assert.deepEqual([...limited.subarray(0,5)],[2,0,2,209,1]);
await writeFile(join(root,"Nhanh.apng"),animated(1,4,3,0));
assert.equal((await preview("Nhanh.apng")).readUInt32LE(35),20);
console.log("PASS APNG timing, loops, alpha, frame disposal, static fallback, ZIP and thumbnail packets.");

const ext4Fixture = process.env.TIGR_APNG_EXT4_FIXTURE;
const ext4Image = join(root,"fixture.img");
const ext4Member = "Ext4 animation.apng";
const digest = data => createHash("sha256").update(data).digest("hex");
let ext4Before = "";
if (helper && bridge && ext4Fixture) {
  await writeFile(ext4Image,gunzipSync(await readFile(ext4Fixture)));
  const ext = resolve(binary,"..",windows ? "rust-fs-ext4.exe" : "rust-fs-ext4");
  await exec(ext,["fs",ext4Image,"import","--verify",join(root,"Động.png"),"/"+ext4Member],{
    windowsHide:true,timeout:20000,
  });
  ext4Before = digest(await readFile(ext4Image));
}

async function until(get,match,message) {
  for (let i=0; i<32; ++i) {
    const value = await get();
    if (match(value)) return value;
    await pause(125);
  }
  throw Error(message);
}

async function nativeAnimation() {
  const app = spawn(binary,[root,"--inspect","0"],{env,windowsHide:true,stdio:["ignore","pipe","inherit"]});
  let log="";
  app.stdout.on("data",data => log+=data);
  try {
    const address = /Inspector port (\d+) token ([a-f0-9]+)/;
    await until(() => log,text => address.test(text),"No native inspector");
    const [,port,token] = log.match(address);
    const window = windows ? String(app.pid) : (await exec(helper,["0","id","0","0"],{timeout:8000})).stdout.trim();
    async function input(action,x=0,y=0) {
      const args = [window,action,String(x),String(y)];
      if (windows) await exec("powershell.exe",["-NoProfile","-ExecutionPolicy","Bypass","-File",helper,...args],{windowsHide:true,timeout:10000});
      else await exec(helper,args,{timeout:7000});
    }
    async function tree() {
      const peer = spawn(process.execPath,[bridge,port,token],{windowsHide:true,stdio:["pipe","pipe","inherit"]});
      let result="";
      peer.stdout.on("data",data => result+=data);
      const done = new Promise(resolve => peer.on("close",resolve));
      peer.stdin.end(JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"ui.inspect_tree",arguments:{}}})+"\n");
      assert.equal(await done,0);
      const reply = JSON.parse(result.trim());
      assert(!reply.result.isError,JSON.stringify(reply.result));
      return JSON.parse(reply.result.content[0].text).widgets;
    }
    const find = (rows,label) => rows.find(row => row.label===label && row.enabled);
    const animation = rows => rows.find(row => row.label==="Animated image")?.state;
    const watch = (label,test) => until(tree,rows => animation(rows) && test(animation(rows)),label);
    async function click(label) {
      const widgets = await until(tree,rows => find(rows,label),"Missing control: "+label);
      const item = find(widgets,label);
      await input("click",item.x+Math.floor(item.w/2),item.y+Math.floor(item.h/2));
    }
    await click("Workspace root");
    await click("Động.png");
    await watch("PNG frame 2",state => state.frames===3 && state.frame===2 && state.playing);
    await click("Pause animation");
    const paused = animation(await watch("Animation did not pause",state => !state.playing));
    await pause(1000);
    assert.deepEqual(animation(await tree()),paused);
    await click("Play animation");
    await watch("Animation did not resume",state => state.playing && state.frame!==paused.frame);
    await click("Một lượt.apng");
    await watch("Finite animation did not hold its last frame",state => state.frame===3 && !state.playing);
    await click("Replay animation");
    await watch("Replay did not start the first frame",state => state.frame===1 && state.playing);
    await click("Expand Tệp nén.zip");
    await click("Expand Ảnh");
    await click("Trong ZIP.apng");
    await watch("ZIP animation did not advance",state => state.frames===3 && state.frame===2 && state.playing);
    await click("Tĩnh.png");
    await until(tree,rows => !animation(rows) && rows.some(item => item.label==="Preview image" && item.state.image_width===2),"Static selection did not clear animation");
    if (ext4Before) {
      await click("fixture.img");
      await click("Browse ext4 image");
      await click("Open ext4 image");
      await click(ext4Member);
      await click("Preview ext4 file");
      await watch("APNG from the ext4 image did not advance",state => state.frames===3 && state.frame===2 && state.playing);
    }
    await input("close");
    await until(() => app.exitCode,code => code===0,"Tigr Files did not close normally");
  } finally {
    if (app.exitCode===null) app.kill();
  }
}

if (helper && bridge) {
  await nativeAnimation();
  console.log("PASS native APNG pause, resume, replay, ZIP selection and static reset via MCP.");
  if (ext4Before) {
    assert.equal(digest(await readFile(ext4Image)),ext4Before);
    console.log("PASS native APNG playback from a read-only ext4 image with an unchanged checksum.");
  }
}

if (process.env.TIGR_APNG_WEB_BIN) {
  const web = spawn(process.env.TIGR_APNG_WEB_BIN,[root],{env,windowsHide:true,stdio:["ignore","pipe","inherit"]});
  let log = "";
  web.stdout.on("data",data => log+=data);
  const closed = new Promise(resolve => web.on("close",resolve));
  try {
    const address = /http:\/\/127\.0\.0\.1:\d+\/#\w+/;
    await until(() => log,text => address.test(text),"The loopback Web package did not start");
    const url = new URL(log.match(address)[0]);
    for (const [file,member] of [["Một lượt.apng",""],["Tệp nén.zip","Ảnh/Trong ZIP.apng"]]) {
      const result = await fetch(url.origin+"/api/preview",{headers:{"X-Browser-Key":url.hash.slice(1),
        "X-Browser-Path":Buffer.from(file).toString("hex"),"X-Browser-Member":Buffer.from(member).toString("hex")},
        signal:AbortSignal.timeout(8000)});
      assert.equal(result.status,200);
      assert.equal(result.headers.get("content-type"),"image/apng");
      assert.deepEqual(Buffer.from(await result.arrayBuffer()),finite);
    }
    console.log("PASS loopback Web serves the exact APNG bytes and media type from disk and ZIP.");
  } finally {
    web.kill();
    await closed;
  }
}
