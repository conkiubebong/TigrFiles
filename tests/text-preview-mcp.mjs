import assert from "node:assert/strict";
import {execFile, spawn} from "node:child_process";
import {mkdir, mkdtemp, readFile, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {createInterface} from "node:readline";
import {setTimeout as pause} from "node:timers/promises";
import {promisify} from "node:util";
import {singleEntryZip} from "./zip-fixture.mjs";

const exec = promisify(execFile);
const [binary, helper, bridge, output] = process.argv.slice(2).map(path => resolve(path));
assert(binary && helper && bridge && output, "Pass the packaged binary, input helper, MCP adapter and evidence directory");
const windows = process.platform === "win32";
const qa = await mkdtemp(join(output, "mcp-text-preview-"));
const root = join(qa, "workspace"), state = join(qa, "state");
await mkdir(root);
const first = "Chào Đà Nẵng Ω";
const document = `${first}\n\tlet value = 42;\nDòng cuối.\n`;
const raw = document.replaceAll("\n", "\r\n");
const longText = "dòng dài có dấu\n".repeat(850);
await writeFile(join(root, "Đọc.txt"), raw);
await writeFile(join(root, "Same text.txt"), raw);
await writeFile(join(root, "Long.txt"), longText);
await writeFile(join(root, "Binary.dat"), Buffer.from([0, 255, 1]));
await writeFile(join(root, "Animation.webp"), await readFile("tests/fixtures/media/animation.webp"));
await writeFile(join(root, "Text archive.zip"), singleEntryZip("Inside.txt", Buffer.from(document), {deflate:true}));

const app = spawn(binary, [root,"--inspect","0"], {windowsHide:true,stdio:["ignore","pipe","inherit"],
  env:{...process.env, TIGR_FILES_LANGUAGE:"en", LOCALAPPDATA:state, XDG_STATE_HOME:state}});
let peer, replies, xid, log = "";
app.stdout.on("data", data => log += data);
const proof = {};

async function perform(action, x = 0, y = 0) {
  const args = [String(windows ? app.pid : xid), action, String(x), String(y)];
  if (windows) await exec("powershell.exe",["-NoProfile","-ExecutionPolicy","Bypass","-File",helper,...args],{windowsHide:true,timeout:10000});
  else await exec(helper,args,{timeout:10000});
}

async function call(id, method, params) {
  peer.stdin.write(JSON.stringify({jsonrpc:"2.0",id,method,params})+"\n");
  const reply = JSON.parse((await replies.next()).value);
  assert.equal(reply.id,id);
  assert(!reply.error && !reply.result.isError, JSON.stringify(reply));
  return reply.result;
}

async function until(predicate) {
  let snapshot;
  for (let i = 0; i < 36; i++) {
    const reply = await call(2,"tools/call",{name:"ui.inspect_tree",arguments:{}});
    snapshot = JSON.parse(reply.content[0].text);
    if (predicate(snapshot)) return snapshot;
    await pause(100);
  }
  throw Error("Expected preview state. Widgets: " + JSON.stringify(snapshot.widgets.filter(x => x.enabled)
    .map(x => [x.label,x.x,x.y,x.focused,x.state?.selection?.slice(0,60)])));
}

async function hit(label, extra = () => true) {
  const match = x => x.enabled && x.label === label && extra(x);
  const widget = (await until(s => s.widgets.some(match))).widgets.find(match);
  await perform("click", widget.x + Math.floor(widget.w / 2), widget.y + Math.floor(widget.h / 2));
}

const textView = x => x.label === "Preview text" && x.enabled && x.state?.read_only === true;
const textState = predicate => until(s => s.widgets.some(x => textView(x) && predicate(x)));
const selectFile = name => hit(name,x => x.x >= 184 && x.y >= 195);
const key = (win,linux,modifier = 0) => perform("key",windows ? win : linux,modifier);

async function readClipboard() {
  if (!windows) {
    assert(process.env.TIGR_TEST_CLIPBOARD_READER,"Pass the X11 clipboard reader executable");
    return (await exec(process.env.TIGR_TEST_CLIPBOARD_READER,[],{timeout:5000})).stdout;
  }
  const result = await exec("powershell.exe",["-NoProfile","-STA","-Command",
    "[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); [Console]::Write((Get-Clipboard -Raw))"],
  {windowsHide:true,timeout:10000});
  return result.stdout;
}

async function copy(expected) {
  await key(67,0x63,2);
  for (let i = 0; i < 8; i++) {
    // Avoid printing any earlier, unrelated clipboard contents on failure.
    if (await readClipboard() === expected) return;
    await pause(80);
  }
  const snapshot = JSON.parse((await call(2,"tools/call",{name:"ui.inspect_tree",arguments:{}})).content[0].text);
  const notice = snapshot.texts.find(x => x.text.toLowerCase().includes("clipboard") || x.text.toLowerCase().includes("copied"));
  assert.fail(`The system clipboard did not contain the selected fixture text${notice ? ` (${notice.text})` : ""}`);
}

try {
  let auth;
  for (let i = 0; i < 100 && !auth; i++) {
    auth = log.match(/Inspector port (\d+) token ([a-f0-9]+)/);
    if (!auth) await pause(65);
  }
  assert(auth,"Native inspector did not start");
  if (!windows) xid = (await exec(helper,["0","id","0","0"],{timeout:5000})).stdout.trim();
  peer = spawn(process.execPath,[bridge,auth[1],auth[2]],{windowsHide:true,stdio:["pipe","pipe","inherit"]});
  replies = createInterface({input:peer.stdout})[Symbol.asyncIterator]();
  await call(1,"initialize",{protocolVersion:"2025-06-18"});

  await hit("Workspace root");
  await selectFile("Đọc.txt");
  await textState(x => x.state.value === document);
  await hit("Preview text");
  await textState(x => x.focused);
  await key(36,0xff50,2);
  await key(35,0xff57,1);
  await textState(x => x.state.selection === first);
  await copy(first);
  await key(65,0x61,2);
  await textState(x => x.state.selection === document);
  await key(46,0xffff);
  await textState(x => x.state.value === document && x.state.selection === document);
  await copy(document);
  assert.equal(await readFile(join(root,"Đọc.txt"),"utf8"),raw);
  proof.partialUnicodeClipboardAndReadOnly = true;

  await selectFile("Same text.txt");
  await textState(x => x.state.value === document && x.state.selection === "");
  proof.selectionResetsForSameTextInDifferentFile = true;

  await selectFile("Long.txt");
  await until(s => s.texts.some(x => x.text === "Showing the beginning of the file."));
  await hit("Preview text");
  await key(65,0x61,2);
  await textState(x => x.state.selection === longText.slice(0,12000));
  await copy(longText.slice(0,12000));
  proof.truncationNoticeExcludedFromClipboard = true;

  await selectFile("Binary.dat");
  const binaryState = await until(s => s.texts.some(x => x.text === "Binary file or non-UTF-8 text."));
  assert(!binaryState.widgets.some(textView));
  proof.binaryStatusRemainsAStatus = true;

  await selectFile("Animation.webp");
  const animated = x => x.label === "Animated image" && x.state?.frames === 2;
  const firstFrame = (await until(s => s.widgets.some(x => animated(x) && x.state.playing)))
    .widgets.find(animated).state.frame;
  await until(s => s.widgets.some(x => animated(x) && x.state.frame !== firstFrame));
  await hit("Pause animation");
  await until(s => s.widgets.some(x => animated(x) && x.state.playing === false));
  proof.animatedWebpAfterTextSwitch = true;

  await selectFile("Text archive.zip");
  await hit("Actions ›");
  await hit("Browse ZIP");
  const inside = (await until(s => s.texts.some(x => x.text === "Inside.txt" && x.x >= 184)))
    .texts.find(x => x.text === "Inside.txt" && x.x >= 184);
  await perform("click",inside.x + 5,inside.y + 5);
  await textState(x => x.state.value === document);
  await hit("Preview text");
  await key(65,0x61,2);
  await textState(x => x.state.selection === document);
  await copy(document);
  proof.zipMemberUsesSameClipboardRoute = true;

  await perform("close");
  for (let i = 0; i < 35 && app.exitCode === null; i++) await pause(100);
  assert.equal(app.exitCode,0);
  await writeFile(join(output,"text-preview-mcp.json"),JSON.stringify(proof,null,2));
  console.log("PASS native text preview selection and Unicode clipboard for files and ZIP members.");
} finally {
  if (peer) peer.stdin.end();
  if (app.exitCode === null) app.kill();
}
