import assert from "node:assert/strict";
import {spawn, execFile} from "node:child_process";
import {mkdtemp, mkdir, readFile, utimes, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {setTimeout as pause} from "node:timers/promises";
import {promisify} from "node:util";

const exec = promisify(execFile);
const [inputBinary, inputHelper, inputMcp, inputOutput] = process.argv.slice(2);
const binary = resolve(inputBinary);
const helper = resolve(inputHelper);
const bridge = resolve(inputMcp);
const output = resolve(inputOutput);
const qa = await mkdtemp(join(output, "mcp-ext4-move-"));
const root = join(qa,"workspace");
await mkdir(root);

const state = join(qa, "state");
const data = join(qa,"data");
await mkdir(data);
const windows = process.platform === "win32";
const children = [];

async function open() {
  const child = spawn(binary, [root, "--inspect", "0"], {
    windowsHide:true, stdio:["ignore", "pipe", "inherit"],
    env:{...process.env, TIGR_FILES_LANGUAGE:"en", LOCALAPPDATA:state, XDG_STATE_HOME:state, XDG_DATA_HOME:data}
  });
  children.push(child);
  let log = "";
  child.stdout.on("data", chunk => {log += chunk;});
  for (let t = 0; t < 80; t++) {
    const auth = log.match(/Inspector port (\d+) token ([a-f0-9]+)/);
    if (auth) return {child, port:auth[1], token:auth[2]};
    await pause(60);
  }
  throw Error("No inspector");
}

async function rpc(app, tool = "ui.inspect_tree") {
  const peer = spawn(bridge.endsWith('.mjs') ? process.execPath : bridge, bridge.endsWith('.mjs') ? [bridge, app.port, app.token] : [app.port, app.token], {windowsHide:true, stdio:["pipe","pipe","inherit"]});
  let reply = "";
  peer.stdout.on("data", chunk => {reply += chunk;});
  const done = new Promise(ok => peer.on("close", ok));
  peer.stdin.end(JSON.stringify({jsonrpc:"2.0",id:1,method:"initialize",params:{protocolVersion:"2025-06-18"}}) + "\n" +
    JSON.stringify({jsonrpc:"2.0",id:2,method:"tools/call",params:{name:tool,arguments:{}}}) + "\n");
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
  throw Error("Expected widget state did not appear: " + JSON.stringify(tree.widgets
    .filter(w => w.enabled)
    .map(w => [w.label,w.state,w.focused])));
}
async function perform(app, action, x = 0, y = 0) {
  const args = [String(app.child.pid), action, String(x), String(y)];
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
import {gunzipSync} from "node:zlib";
import {createHash} from "node:crypto";
const fixture = resolve(process.argv[6]);
const digest = data=>createHash("sha256").update(data).digest("hex");
const img = join(root,"fixture.img");
const original = gunzipSync(await readFile(fixture));
await writeFile(img,original);
const ext = join(resolve(binary,".."),windows ? "rust-fs-ext4.exe" : "rust-fs-ext4");
const folder = "/Cây thư mục";
const sourceName = "Tệp gốc.txt";
const branch = "Nhánh";
const testDelete = process.env.TIGR_TEST_EXT4_DELETE === "1";
const empty = "Thư mục trống";
const link = "Liên kết";
const alias = "Bản liên kết cứng.txt";
const sentinel = join(qa,"sentinel.txt");
await writeFile(sentinel,"original destination");
const call = (...args) => exec(ext,["fs",img,...args],{windowsHide:true,timeout:20000});
await call("import","--verify",sentinel,folder + "/" + branch + "/" + sourceName);
if (testDelete) {
  const branchPath = folder + "/" + branch;
  await call("mkdir", branchPath + "/" + empty);
  await call("ln", folder + "/" + sourceName, branchPath + "/" + alias);
  await call("ln", "-s", "raw.bin", branchPath + "/" + link);
}
const originalHash = digest(await readFile(img));
const has = label => w => w.some(x=>x.label===label && x.enabled);
const proof = {};
async function type(app,label,value) {
  const tree = await until(app,has(label));
  const entry = tree.widgets.find(x=>x.label===label && x.enabled);
  await click(app,label);
  const args = [String(app.child.pid),"type",String((entry.state?.value??"").length),"0",
    windows?Buffer.from(value).toString("base64"):value];
  if (windows) await exec("powershell.exe",["-NoProfile","-ExecutionPolicy","Bypass","-File",helper,...args],{windowsHide:true,timeout:12000});
  else await exec(helper,args,{timeout:12000});
  await until(app,w=>w.some(x=>x.label===label && x.state?.value===value));
}
async function visibleText(app,value) {
  for (let i=0;i<30;i++) {
    const snap = await rpc(app);
    if (snap.texts.some(x=>x.text.includes(value))) return snap;
    await pause(150);
  }
  throw Error("Missing rendered text: "+value);
}

async function enter(app,name) {
  await click(app,name);
  await click(app,"Open ext4 folder");
}

const stageMove = async (app,name) => {
  await click(app,name);
  await click(app,"Move ext4 item…");
  await until(app,has("Move here"));
};

async function list(path) {
  const {stdout} = await call("ls",path);
  return JSON.parse(stdout).map(row => row.name);
}

try {
  const app = await open();
  await click(app,"Workspace root");
  await click(app,"fixture.img");
  await click(app,"Browse ext4 image");
  await click(app,"Open ext4 image");
  await enter(app,"Cây thư mục");
  await click(app,sourceName);
  const readOnly = await until(app,has("Export ext4 file"));
  assert(!readOnly.widgets.some(w => w.label === "Move ext4 item…" && w.enabled));
  if (testDelete) assert(!readOnly.widgets.some(w => w.label === "Delete ext4 item…" && w.enabled));
  await click(app,"Allow writes to the image");
  await stageMove(app,sourceName);
  await enter(app,branch);
  await click(app,"Move here");
  await visibleText(app,"already exists");
  assert.equal(digest(await readFile(img)),originalHash);
  assert((await list(folder)).includes(sourceName));
  assert((await list(folder + "/" + branch)).includes(sourceName));
  proof.collisionLeftImageIdentical = true;

  const newName = "Moved file.txt";
  await type(app,"Destination name in image",newName);
  await click(app,"Move here");
  await visibleText(app,"Item moved within the ext4 image.");
  await until(app,has(newName));
  assert(!(await list(folder)).includes(sourceName));
  const moved = join(qa,"moved.txt");
  const kept = join(qa,"kept.txt");
  await call("export","--verify",folder + "/" + branch + "/" + newName,moved);
  await call("export","--verify",folder + "/" + branch + "/" + sourceName,kept);
  assert.equal(await readFile(moved,"utf8"),"Nội dung thử nghiệm.\n");
  assert.equal(await readFile(kept,"utf8"),"original destination");
  proof.movedFileAndKeptDestination = true;

  await click(app,"Parent folder");
  await stageMove(app,branch);
  await enter(app,branch);
  const beforeNested = digest(await readFile(img));
  await click(app,"Move here");
  await visibleText(app,"Choose a different destination in the ext4 image.");
  await click(app,"Cancel ext4 move");
  assert.equal(digest(await readFile(img)),beforeNested);
  proof.descendantRejectedAndCancelUnchanged = true;

  await click(app,"Parent folder");
  await stageMove(app,branch);
  await click(app,"Parent folder");
  await until(app,has("Cây thư mục"));
  const changed = new Date(Date.now()-60000);
  await utimes(img,changed,changed);
  await click(app,"Move here");
  await visibleText(app,"The ext4 image changed. Reload it and select the item again.");
  assert.equal(digest(await readFile(img)),beforeNested);
  await click(app,"Cancel ext4 move");
  await enter(app,"Cây thư mục");
  await stageMove(app,branch);
  await click(app,"Parent folder");
  await until(app,has("Cây thư mục"));
  await click(app,"Move here");
  await visibleText(app,"Item moved within the ext4 image.");
  await until(app,has(branch));
  assert(!(await list(folder)).includes(branch));
  assert((await list("/")).includes(branch));
  assert((await list("/" + branch)).includes(newName));
  const raw = join(qa,"raw.bin");
  await call("export","--verify","/" + branch + "/raw.bin",raw);
  assert.deepEqual(await readFile(raw),Buffer.from([1,0,255,128,2]));
  proof.externalChangeRejectedThenDirectoryMoved = true;
  if (testDelete) {
    const prepareDelete = async name => {
      await click(app, name);
      await click(app, "Delete ext4 item…");
      await until(app, has("Permanently delete"));
    };
    const confirmDelete = () => click(app, "Permanently delete");
    const branchPath = "/" + branch;
    const beforeDelete = digest(await readFile(img));
    await prepareDelete(branch);
    await confirmDelete();
    await visibleText(app, "not empty");
    assert.equal(digest(await readFile(img)), beforeDelete);
    proof.nonEmptyDirectoryUnchanged = true;

    await enter(app, branch);
    await prepareDelete(newName);
    await click(app, "Cancel");
    await until(app, has("Delete ext4 item…"));
    assert.equal(digest(await readFile(img)), beforeDelete);
    proof.cancelDeleteUnchanged = true;

    await prepareDelete(newName);
    const stale = new Date(Date.now() - 120000);
    await utimes(img, stale, stale);
    await confirmDelete();
    await visibleText(app, "The ext4 image changed. Reload it and select the item again.");
    assert.equal(digest(await readFile(img)), beforeDelete);
    proof.staleDeleteUnchanged = true;
    await click(app, "Reload image");
    await until(app, has(newName));

    for (const name of [newName, empty, link]) {
      await prepareDelete(name);
      await confirmDelete();
      await visibleText(app, "Item deleted from the ext4 image.");
      await until(app, w => !has(name)(w));
      assert(!(await list(branchPath)).includes(name));
    }
    const aliased = join(qa, "aliased.txt");
    const rawAfter = join(qa, "raw-after.bin");
    await call("export", "--verify", branchPath + "/" + alias, aliased);
    await call("export", "--verify", branchPath + "/raw.bin", rawAfter);
    assert.equal(await readFile(aliased, "utf8"), "Nội dung thử nghiệm.\n");
    assert.deepEqual(await readFile(rawAfter), Buffer.from([1,0,255,128,2]));
    proof.deletedFileEmptyDirectoryAndSymlink = true;
    proof.hardlinkContentAndSymlinkTargetPreserved = true;
  }
  proof.image = img;
  proof.finalImageSha256 = digest(await readFile(img));
  await click(app,"Close ext4 image");
  await close(app);
  await writeFile(join(output,"ext4-move-mcp.json"),JSON.stringify(proof,null,2));
  console.log("PASS ext4 move, collision refusal, verified bytes, cancel, stale image and intact directory.");
  if (testDelete) console.log("PASS ext4 deletion, canceled and stale requests, non-empty refusal and link handling.");
} finally {
  for (const child of children) if (child.exitCode === null) child.kill();
}
