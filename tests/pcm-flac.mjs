import assert from "node:assert/strict";
import {singleEntryZip} from "./zip-fixture.mjs";
import {spawn, execFile} from "node:child_process";
import {createHash} from "node:crypto";
import {mkdtemp, mkdir, readdir, readFile, writeFile, rm} from "node:fs/promises";
import {join, resolve} from "node:path";
import {setTimeout as pause} from "node:timers/promises";
import {promisify} from "node:util";
import {gunzipSync} from "node:zlib";

const exec = promisify(execFile);
const args = process.argv.slice(2);
assert.equal(args.length, 6, "Pass BINARY INPUT_HELPER MCP_ADAPTER OUTPUT_DIR FLAC_FIXTURE PCM_REFERENCE");
const [inputBinary, inputHelper, inputMcp, inputOutput, inputFixture, inputExpected] = args;
const binary = resolve(inputBinary);
const helper = resolve(inputHelper);
const bridge = resolve(inputMcp);
const output = resolve(inputOutput);
const qa = await mkdtemp(join(output, "mcp-pcm-flac-"));
const root = join(qa,"workspace");
await mkdir(root);
const state = join(qa, "state");
const data = join(qa,"data");
await mkdir(data);
const windows = process.platform === "win32";
const children = [];
const scratch = join(qa, "tmp");
await mkdir(scratch);
const stagePrefixes = [".tigr-files-pcm-", ".tigr-files-media-", "tigr-ext4-preview-"];
const staged = async () => (await readdir(scratch)).filter(name => stagePrefixes.some(prefix => name.startsWith(prefix)));

async function open() {
  const child = spawn(binary, [root, "--inspect", "0"], {
    windowsHide:true, stdio:["ignore", "pipe", "inherit"],
    env:{...process.env, TIGR_FILES_LANGUAGE:"en",LOCALAPPDATA:state, XDG_STATE_HOME:state, XDG_DATA_HOME:data, TMP:scratch, TEMP:scratch, TMPDIR:scratch}
  });
  children.push(child);
  let log = "";
  child.stdout.on("data", chunk => {log += chunk;});
  for (let t = 0; t < 80; t++) {
    const auth = log.match(/Inspector port (\d+) token ([a-f0-9]+)/);
    if (auth) {
      const xid=windows ? "" : (await exec(helper,["0","id","0","0"],{timeout:5000})).stdout.trim();
      return {child, xid, port:auth[1], token:auth[2]};
    }
    await pause(60);
  }
  throw Error("No inspector");
}

async function rpc(app) {
  const peer = spawn(bridge.endsWith('.mjs') ? process.execPath : bridge, bridge.endsWith('.mjs') ? [bridge, app.port, app.token] : [app.port, app.token], {windowsHide:true, stdio:["pipe","pipe","inherit"]});
  let reply = "";
  peer.stdout.on("data", chunk => {reply += chunk;});
  const done = new Promise(ok => peer.on("close", ok));
  peer.stdin.end(JSON.stringify({jsonrpc:"2.0",id:1,method:"initialize",params:{protocolVersion:"2025-06-18"}}) + "\n" +
    JSON.stringify({jsonrpc:"2.0",id:2,method:"tools/call",params:{name:"ui.inspect_tree",arguments:{}}}) + "\n");
  assert.equal(await done, 0);
  const response = JSON.parse(reply.trim().split(/\r?\n/).at(-1));
  assert(!response.result.isError, JSON.stringify(response.result));
  return JSON.parse(response.result.content[0].text);
}

async function until(app, match) {
  let tree;
  for (let trial = 0; trial < 25; trial++) {
    tree = await rpc(app);
    if (match(tree.widgets)) return tree;
    await pause(150);
  }
  throw Error("Expected widget state did not appear: " + JSON.stringify(tree.widgets.filter(w => w.y<420).map(w => [w.label,w.x,w.y,w.h,w.selected])));
}
async function perform(app, action, x = 0, y = 0, ...to) {
  const args = [String(windows?app.child.pid:app.xid), action, String(x), String(y), ...to.map(String)];
  if (windows) {
    await exec("powershell.exe", ["-NoProfile","-ExecutionPolicy","Bypass","-File",helper,...args], {windowsHide:true,timeout:10000});
  } else {
    await exec(helper, args, {timeout:10000});
  }
}
async function click(app, title, extra = () => true) {
  const matches = x => x.label === title && x.enabled && extra(x);
  const tree = await until(app, w => w.some(matches));
  const widget = tree.widgets.find(matches);
  await perform(app, "click", widget.x + Math.floor(widget.w / 2), widget.y + Math.floor(widget.h / 2));
}
async function close(app) {
  await perform(app, "close");
  for (let i=0; i<30 && app.child.exitCode === null; ++i) await pause(100);
  assert.equal(app.child.exitCode,0,"Graceful window close should save the session");
}

const proof = {};
const flac = await readFile(inputFixture);
const expected = await readFile(inputExpected);
const frames = 224000;
assert.equal(expected.length, frames * 4, "Expected a 28-second stereo PCM16 reference at 8 kHz");
const local = join(root, "âm thanh.flac");
await writeFile(local, flac);
await writeFile(join(root, "audio.zip"), singleEntryZip("bản ghi.flac", flac, {deflate:true}));
await writeFile(join(root, "read.txt"), "Leave the audio preview");

async function decode(path, valid) {
  const directory = await mkdtemp(join(scratch, ".tigr-files-pcm-"));
  try {
    const {stdout} = await exec(binary, ["--pcm-flac", path, directory], {
      timeout:30000, windowsHide:true
    });
    if (!valid) {
      assert.equal(stdout.trim(), "");
      assert.deepEqual(await readdir(directory), []);
      return;
    }
    const [packet, rate, channels, samples, name] = stdout.trim().split("|");
    assert.deepEqual([packet, Number(rate), Number(channels), Number(samples)], ["pcm", 8000, 2, frames]);
    assert.match(name, /^audio-[a-z0-9]+$/);
    assert.deepEqual(await readFile(join(directory, name)), expected);
  } finally {
    await rm(directory, {recursive:true});
  }
}

await decode(local, true);
const damagedPath = join(qa, "corrupt.flac");
const damaged = Buffer.from(flac);
damaged[damaged.length - 1] ^= 1;
await writeFile(damagedPath, damaged);
await decode(damagedPath, false);
await writeFile(damagedPath, flac.subarray(0, flac.length - 1));
await decode(damagedPath, false);
proof.workerSamples = frames;
proof.rejectedCorruptAndTruncated = true;

const imageFixture = process.env.TIGR_FLAC_EXT4_FIXTURE;
const image = join(root, "fixture.img");
const imageMember = "Ext4 audio.flac";
const imageDigest = async () => createHash("sha256").update(await readFile(image)).digest("hex");
let beforePreview;
if (imageFixture) {
  await writeFile(image, gunzipSync(await readFile(imageFixture)));
  const ext4 = resolve(binary, "..", windows ? "rust-fs-ext4.exe" : "rust-fs-ext4");
  await exec(ext4, ["fs", image, "import", "--verify", local, "/" + imageMember], {
    timeout:30000, windowsHide:true
  });
  beforePreview = await imageDigest();
}

const bar=widgets=>widgets.find(w=>w.label==="Playback position");
const native=widgets=>bar(widgets)?.state?.backend==="pcm";
try{
  const app=await open();
  await click(app,"Workspace root");
  await click(app,"âm thanh.flac");
  await click(app,"Play");
  await until(app,w=>native(w)&&bar(w).state.position_seconds>=1);
  await click(app,"Pause");
  const paused=(await until(app,w=>native(w)&&bar(w).state.paused===1)).widgets.find(w=>w.label==="Playback position");
  await perform(app,"click",paused.x+Math.floor(paused.w*3/4),paused.y+Math.floor(paused.h/2));
  const sought=await until(app,w=>native(w)&&bar(w).state.paused===1&&bar(w).state.position_seconds>=20&&bar(w).state.position_seconds<=21);
  proof.nativePausedSeek=bar(sought.widgets).state.position_seconds;
  await click(app,"Mute");
  await until(app,w=>native(w)&&bar(w).state.muted===1);
  proof.muted=true;
  await click(app,"Play");
  await until(app,w=>native(w)&&bar(w).state.paused===0&&bar(w).state.position_seconds>proof.nativePausedSeek);
  await click(app,"read.txt");
  await until(app,w=>!bar(w));
  assert.deepEqual(await staged(), []);
  proof.localSelectionCleanup=true;
  await click(app,"Expand audio.zip");
  await click(app,"bản ghi.flac");
  await click(app,"Play");
  const zipped=await until(app,w=>native(w)&&bar(w).state.duration_seconds===28&&bar(w).state.position_seconds>=1);
  assert.equal((await staged()).length, 2);
  proof.zipBackend=bar(zipped.widgets).state.backend;
  await click(app,"Preview",w=>w.y<110);
  await until(app,w=>!bar(w));
  assert.deepEqual(await staged(), []);
  proof.previewHiddenCleanup=true;
  if (beforePreview) {
    await click(app, "Preview", w => w.y < 110);
    await click(app, "fixture.img");
    await click(app, "Browse ext4 image");
    await click(app, "Open ext4 image");
    await click(app, imageMember);
    await click(app, "Preview ext4 file");
    await click(app, "Play");
    const ext4 = await until(app, w => native(w) && bar(w).state.duration_seconds === 28 && bar(w).state.position_seconds >= 1);
    proof.ext4Backend = bar(ext4.widgets).state.backend;
    assert.equal((await staged()).length, 2);
  }
  await close(app);
  assert.deepEqual(await staged(), []);
  if (beforePreview) {
    assert.equal(await imageDigest(), beforePreview);
    proof.ext4Unchanged = true;
  }
  await writeFile(join(output,"pcm-flac-mcp.json"),JSON.stringify(proof,null,2));
  console.log("PASS native FLAC playback, pause, seek, mute and selection cleanup.");
} finally {for(const child of children) if(child.exitCode===null) child.kill();}
