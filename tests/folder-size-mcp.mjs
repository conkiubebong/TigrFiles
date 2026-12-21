import assert from "node:assert/strict";
import {execFile, spawn} from "node:child_process";
import {mkdir, mkdtemp, readdir, readFile, stat, utimes, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {setTimeout as pause} from "node:timers/promises";
import {promisify} from "node:util";

const exec = promisify(execFile);
const [binary, input, adapter, output] = process.argv.slice(2).map(path => resolve(path));
assert(output, "Pass the binary, native input helper, MCP adapter and evidence directory");
const windows = process.platform === "win32";
const testFolderBar = process.env.TIGR_TEST_FOLDER_BAR === "1";
const qa = await mkdtemp(join(output, "mcp-folder-size-"));
const root = join(qa, "workspace"), state = join(qa, "state");
const folderName = "Kho dữ liệu";
const folder = join(root, folderName), branch = join(folder, "nhánh con");
await mkdir(branch, {recursive:true});
const payload = join(branch, "dữ liệu.bin");
await writeFile(payload, Buffer.alloc(1536));
const wholeSecond = Math.floor(Date.now() / 1000) - 60;
await utimes(folder, wholeSecond, wholeSecond + 0.1);
const initialMtime = (await stat(folder)).mtimeMs;
const applications = [];

async function open() {
  const child = spawn(binary, [root,"--inspect","0"], {
    windowsHide:true, stdio:["ignore","pipe","inherit"],
    env:{...process.env, TIGR_FILES_LANGUAGE:"en", LOCALAPPDATA:state, XDG_STATE_HOME:state}
  });
  applications.push(child);
  let log = "";
  child.stdout.on("data", chunk => log += chunk);
  for (let attempt = 0; attempt < 100; attempt++) {
    const auth = log.match(/Inspector port (\d+) token ([a-f0-9]+)/);
    if (auth) {
      const id = windows ? child.pid
        : (await exec(input, ["0","id","0","0"], {timeout:5000})).stdout.trim();
      return {child,id,port:auth[1],token:auth[2]};
    }
    await pause(65);
  }
  throw new Error("DaoMaiUI inspector failed to start");
}

async function inspect(app) {
  const peer = spawn(process.execPath, [adapter,app.port,app.token], {
    windowsHide:true, stdio:["pipe","pipe","inherit"]
  });
  let reply = "";
  peer.stdout.on("data", chunk => reply += chunk);
  const done = new Promise(ok => peer.on("close",ok));
  const requests = [
    {jsonrpc:"2.0",id:1,method:"initialize",params:{protocolVersion:"2025-06-18"}},
    {jsonrpc:"2.0",id:2,method:"tools/call",params:{name:"ui.inspect_tree",arguments:{}}}
  ];
  peer.stdin.end(requests.map(request => JSON.stringify(request)).join("\n") + "\n");
  assert.equal(await done,0);
  const {result} = JSON.parse(reply.trim().split(/\r?\n/).at(-1));
  assert(!result.isError,JSON.stringify(result));
  return JSON.parse(result.content[0].text);
}

async function until(app, predicate) {
  let snapshot;
  for (let attempt=0; attempt<32; attempt++) {
    snapshot = await inspect(app);
    const match = predicate(snapshot);
    if (match) return match;
    await pause(100);
  }
  throw new Error(JSON.stringify(snapshot.texts.map(({text,x,y}) => [text,x,y])));
}

async function perform(app, action, x=0, y=0) {
  const args = [String(app.id),action,String(x),String(y)];
  if (windows) {
    await exec("powershell.exe",["-NoProfile","-ExecutionPolicy","Bypass","-File",input,...args],
      {windowsHide:true,timeout:20000});
  } else {
    await exec(input,args,{timeout:5000});
  }
}

async function click(app, label, accepts = () => true) {
  const item = await until(app, snapshot => snapshot.widgets.find(w => w.enabled && w.label === label && accepts(w)));
  await perform(app,"click",item.x + Math.floor(item.w/2),item.y + Math.floor(item.h/2));
}

async function close(app) {
  await perform(app,"close");
  for (let attempt=0; attempt<40 && app.child.exitCode===null; attempt++) await pause(100);
  assert.equal(app.child.exitCode,0);
}

function valueOnRow(snapshot, display) {
  const row = snapshot.texts.find(run => run.text === folderName && run.x >= 184);
  return row && snapshot.texts.find(run => run.text === display && run.y === row.y && run.x > row.x);
}

const workspaceState = join(state,"tigr-files","workspaces");
const key = Buffer.from(folderName).toString("hex");
async function cacheRecord() {
  const files = (await readdir(workspaceState)).filter(file => file.endsWith(".state"));
  assert.equal(files.length,1);
  const path = join(workspaceState,files[0]);
  const text = await readFile(path,"utf8");
  const row = text.split("\n").find(line => line.startsWith("folder-size|" + key + "|"));
  assert(row,"Expected a saved size for the Unicode folder");
  return {path,text,row,fields:row.split("|")};
}

async function setFolderBar(app, position) {
  await click(app,"⌄",widget => widget.y < 58);
  await click(app,"Settings");
  await click(app,"File browsing");
  await click(app,"Folder information bar");
  await click(app,position);
  await click(app,"Close settings");
}

async function verifyFolderBar() {
  let app = await open();
  await click(app,"Workspace root");
  const bar = (snapshot,count) => snapshot.texts.find(run => run.text.startsWith(count + " loaded item"));
  const row = snapshot => snapshot.widgets.find(w => w.enabled && w.label === folderName && w.x >= 184);
  await until(app,row);
  assert(!bar(await inspect(app),1));
  await setFolderBar(app,"Top");
  const top = await until(app,snapshot => {
    const summary = bar(snapshot,1);
    return summary?.text.includes("1 KB") && row(snapshot) && summary.y < row(snapshot).y ? summary : null;
  });
  const stateBefore = await inspect(app);
  assert(stateBefore.texts.some(run => run.text === "Copy" && run.y < row(stateBefore).y) &&
    !stateBefore.widgets.some(w => w.label === "Copy" && w.enabled && w.y < row(stateBefore).y),
    "Copy is disabled without a file selection");
  await click(app,folderName,w => w.x >= 184);
  await click(app,"Copy",w => w.y < 250);
  await until(app,snapshot => snapshot.texts.some(run => run.text.endsWith("Copied " + folderName)));
  await setFolderBar(app,"Bottom");
  const bottom = await until(app,snapshot => {
    const summary = bar(snapshot,1);
    return summary?.text.includes("1 KB") && row(snapshot) && summary.y > row(snapshot).y ? summary : null;
  });
  await close(app);
  const files = (await readdir(workspaceState)).filter(name => name.endsWith(".state"));
  const saved = await readFile(join(workspaceState,files[0]),"utf8");
  assert.match(saved,/^file-view\|0\|1$/m);
  assert.match(saved,/^folder-bar\|2$/m);
  assert.match(saved,/^folder-size\|\|[^|]+\|1536\|/m);
  app = await open();
  await until(app,snapshot => bar(snapshot,1)?.y === bottom.y);
  await click(app,"Split view");
  const split = await until(app,snapshot => {
    const summaries = snapshot.texts.filter(run => run.text.startsWith("1 loaded item") && run.y === bottom.y);
    return summaries.length === 2 && summaries[0].x < summaries[1].x ? summaries.map(run => run.x) : null;
  });
  await click(app,"Split view");
  await setFolderBar(app,"Off");
  await until(app,snapshot => row(snapshot) && !bar(snapshot,1));
  await close(app);
  await writeFile(join(output,"folder-bar-mcp.json"),JSON.stringify({top:top.y,bottom:bottom.y,split,workspaceBytes:1536},null,2));
  console.log("PASS MCP folder bar positions, native Copy, workspace root size cache and persisted visibility.");
}

async function verifyFolderSizes() {
  const proof = {};
  let app = await open();
  await click(app,"Workspace root");
  await until(app,snapshot => valueOnRow(snapshot,"1 KB"));
  await close(app);
  const initial = await cacheRecord();
  assert.equal(Number(initial.fields[3]),1536);

  app = await open();
  await until(app,snapshot => valueOnRow(snapshot,"1 KB"));
  await close(app);
  const reused = await cacheRecord();
  assert.equal(reused.row,initial.row,"A fresh total should retain its original measurement time");
  proof.reused = reused.fields;

  await writeFile(join(folder,"new.bin"),Buffer.alloc(4096));
  await utimes(folder,wholeSecond,wholeSecond + 0.8);
  const changedMtime = (await stat(folder)).mtimeMs;
  assert.equal(Math.floor(changedMtime/1000),Math.floor(initialMtime/1000));
  assert.notEqual(changedMtime,initialMtime);
  app = await open();
  await until(app,snapshot => valueOnRow(snapshot,"5 KB"));
  await close(app);
  const direct = await cacheRecord();
  assert.notEqual(direct.fields[2],reused.fields[2]);
  assert.equal(Number(direct.fields[3]),5632);
  proof.directChangeSameSecond = direct.fields;

  await writeFile(payload,Buffer.alloc(10240));
  assert.equal((await stat(folder)).mtimeMs,changedMtime);
  const older = direct.fields.slice();
  older[4] = String(Date.now()-31000);
  await writeFile(direct.path,direct.text.replace(direct.row,older.join("|")));
  app = await open();
  await until(app,snapshot => valueOnRow(snapshot,"14 KB"));
  await close(app);
  const nested = await cacheRecord();
  assert.equal(nested.fields[2],direct.fields[2]);
  assert.equal(Number(nested.fields[3]),14336);
  assert(Number(nested.fields[4]) > Number(older[4]));
  proof.nestedChangeAfterExpiry = nested.fields;

  await writeFile(payload,Buffer.alloc(12288));
  app = await open();
  await until(app,snapshot => valueOnRow(snapshot,"14 KB"));
  await click(app,"↻");
  await until(app,snapshot => valueOnRow(snapshot,"16 KB"));
  await close(app);
  const refreshed = await cacheRecord();
  assert.equal(Number(refreshed.fields[3]),16384);
  proof.refreshed = refreshed.fields;
  await writeFile(join(output,"folder-size-mcp.json"),JSON.stringify(proof,null,2));
  console.log("PASS MCP folder sizes, Unicode session cache reuse, same-second invalidation, nested expiry and manual refresh.");
}

try {
  if (testFolderBar) await verifyFolderBar();
  else await verifyFolderSizes();
} finally {
  for (const child of applications) if (child.exitCode === null) child.kill();
}
