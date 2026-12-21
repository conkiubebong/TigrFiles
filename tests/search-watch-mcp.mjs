
import assert from "node:assert/strict";

import {spawn,execFile} from "node:child_process";
import {mkdtemp,mkdir,rename,unlink,writeFile} from "node:fs/promises";
import {join,resolve} from "node:path";
import {createInterface} from "node:readline";
import {setTimeout as pause} from "node:timers/promises";
import {promisify} from "node:util";

const exec=promisify(execFile);
const args=process.argv.slice(2);
assert.equal(args.length,4,"Pass the packaged binary, native input helper, MCP adapter and evidence directory");
const [binary,helper,bridge,output]=args.map(x=>resolve(x));
const windows=process.platform==="win32";
const patterns = process.env.TIGR_TEST_SEARCH_PATTERNS === "1";
const inputHistory = process.env.TIGR_TEST_INPUT_HISTORY === "1";
const machineRoots = (process.env.TIGR_TEST_MACHINE_ROOTS ?? "").split("|").filter(Boolean);
const indexControls = process.env.TIGR_TEST_INDEX_CONTROLS === "1";
const qa=await mkdtemp(join(output,"mcp-search-watch-"));
const root=join(qa,"workspace"), state=join(qa,"state");
const cache=join(root,"private-index");
const supplemental=join(qa,"Kho bổ sung");
const deep=join(root,"Nhánh", "Sâu");
const externalDeep=join(supplemental,"Thư mục con");
for (const path of [deep,cache,externalDeep]) await mkdir(path,{recursive:true});
const oldName="zqtest-trước.txt";
const newName="zqtest-sau.txt";
const nestedName="zqtest-mới.txt";
const nestedRenamed="zqtest-đổi tên.txt";
await writeFile(join(deep,oldName),"before");
if (patterns) {
  for (const name of ["IMG_é001.jpg", "IMG_é0001.jpg", "DOC12.txt", "DOC1.txt"]) {
    await writeFile(join(deep, name), "indexed");
  }
}
const apps=[];
async function x11id() {
  const reply=await exec(helper,["0","id","0","0"],{timeout:5000});
  return reply.stdout.trim();
}
async function open(location = root) {
  const child=spawn(binary,[location,"--inspect","0"],{windowsHide:true,stdio:["ignore","pipe","inherit"],env:{...process.env,TIGR_FILES_LANGUAGE:"en",LOCALAPPDATA:state,XDG_STATE_HOME:state}});
  const app={child,pid:child.pid,log:""};
  apps.push(app);
  child.stdout.on("data", chunk=>app.log += chunk);
  for(let i=0;i<100;i++) {
    const auth=app.log.match(/Inspector port (\d+) token ([a-f0-9]+)/);
    if(auth) {
      [app.port,app.token]=auth.slice(1);
      if(!windows && (!patterns || inputHistory)) app.xid=await x11id();
      return app;
    }
    await pause(65);
  }
  throw Error("No inspector for source window");
}
async function rpc(app) {
  if (!app.peer) {
    app.peer=spawn(process.execPath,[bridge,app.port,app.token],{windowsHide:true,stdio:["pipe","pipe","inherit"]});
    app.replies=createInterface({input:app.peer.stdout})[Symbol.asyncIterator]();
    app.child.once("close",()=>app.peer.stdin.end());
    app.peer.stdin.write(JSON.stringify({jsonrpc:"2.0",id:1,method:"initialize",params:{protocolVersion:"2025-06-18"}})+"\n");
    assert.equal(JSON.parse((await app.replies.next()).value).id,1);
  }
  app.peer.stdin.write(JSON.stringify({jsonrpc:"2.0",id:2,method:"tools/call",params:{name:"ui.inspect_tree",arguments:{}}})+"\n");
  const reply=await app.replies.next();
  assert(!reply.done, `Inspector closed (native exit ${app.child.exitCode ?? app.child.signalCode ?? "pending"})`);
  const response=JSON.parse(reply.value);
  assert(!response.result.isError,JSON.stringify(response.result));
  const snapshot = JSON.parse(response.result.content[0].text);
  return [...snapshot.widgets, ...snapshot.texts.map(run => ({...run,label:run.text,painted:true}))];
}
async function until(app, match, attempts = 28) {
  let widgets;
  for(let i=0;i<attempts;i++) {
    widgets=await rpc(app);
    if(match(widgets)) return widgets;
    await pause(machineRoots.length ? 350 : 125);
  }
  throw Error("Expected native state: "+JSON.stringify(widgets.filter(x=>x.enabled).map(x=>[x.label,x.role,x.x,x.y,x.state])));
}
async function perform(app,action,x=0,y=0,...to) {
  const args=[String(windows || (patterns && !inputHistory) ? app.pid : app.xid),action,String(x),String(y),...to.map(String)];
  if(windows) await exec("powershell.exe",["-NoProfile","-ExecutionPolicy","Bypass","-File",helper,...args],{windowsHide:true,timeout:20000});
  else await exec(helper,args,{timeout:10000});
}
const center=w=>[w.x+Math.floor(w.w/2),w.y+Math.floor(w.h/2)];
async function hit(app,label,extra=()=>true,action="click") {
  const match=w=>w.enabled && w.label===label && extra(w);
  const widgets=await until(app,w=>w.some(match));
  await perform(app,action,...center(widgets.find(match)));
}
async function close(app) {
  await perform(app, "close");
  for (let i = 0; i < 35 && app.child.exitCode === null; ++i) await pause(100);
  assert.equal(app.child.exitCode, 0);
}
async function typeQuery(app, label, value) {
  const match = w => w.enabled && w.label === label && typeof w.state?.value === "string";
  const input = (await until(app, w => w.some(match))).find(match);
  await hit(app, label, w => typeof w.state?.value === "string");
  await perform(app, "type", input.state.value.length, 0, windows ? Buffer.from(value).toString("base64") : value);
  await until(app, w => w.some(x => match(x) && x.state.value === value));
}

async function waitFor(predicate, limit, label) {
  const started = Date.now();
  while (Date.now() - started < limit) {
    if (predicate()) return;
    await pause(35);
  }
  throw Error("Timed out waiting for " + label);
}

async function verifyAdditionalRoot() {
  const watcher = spawn(binary,["--search-index-watch",root,cache,"0",supplemental],{
    windowsHide:true, stdio:["ignore","pipe","inherit"]
  });
  let output = "";
  watcher.stdout.on("data",chunk => output += chunk);
  try {
    await waitFor(() => /^ready\r?$/m.test(output),8000,"the index to become ready");
    await writeFile(join(cache,"internal.tmp"),"unrelated index output");
    await rename(join(cache,"internal.tmp"),join(cache,"internal.idx"));
    await pause(450);
    assert.equal(watcher.exitCode,null,"Private index files must not trigger a rescan");
    assert(!output.includes("changed"));
    await writeFile(join(externalDeep,"Có dấu.txt"),"external");
    await waitFor(() => /^changed\r?$/m.test(output),8000,"the external root notification");
    await waitFor(() => watcher.exitCode !== null,3000,"the finished watch process");
    assert.equal(watcher.exitCode,0);
  } finally {
    if (watcher.exitCode === null) watcher.kill();
  }
}

const resultIs = (widgets,name) => widgets.some(w => w.enabled && w.x >= 184 && w.y >= 286 && w.label === name);
const proof = {};
async function verifyInputHistory() {
  const address = "Enter a path", home = "Search workspace files", launcher = "Find an app, file, or folder";
  const first = "History Alpha", second = "History Archive";
  for (const name of [first,second]) await mkdir(join(root,name));
  const key = (app,win,x11,mods = 0) => perform(app,"key",windows ? win : x11,mods);
  const openAddress = async app => {
    await key(app,76,0x6c,2);
    await until(app,w => w.some(x => x.label === address && typeof x.state?.value === "string" && x.focused));
  };
  const crumb = (app,name) => until(app,w => w.some(x => x.enabled && x.y < 105 && x.label === name && x.state?.selected));
  const suggestion = (app,predicate) => until(app,w => w.some(x => x.painted && predicate(x.label)));
  const accept = async app => {
    await key(app,40,0xff54);
    await key(app,13,0xff0d);
  };

  const app = await open();
  for (const name of [first,second]) {
    await openAddress(app);
    await typeQuery(app,address,name);
    await key(app,13,0xff0d);
    await crumb(app,name);
  }
  await hit(app,"Home",w => w.x < 165);
  await typeQuery(app,home,"zqtest");
  await key(app,13,0xff0d);
  await until(app,w => resultIs(w,oldName));
  await typeQuery(app,home,"re:[");
  await key(app,13,0xff0d);
  await until(app,w => w.some(x => x.painted && x.label === "The search pattern is invalid or too long."));
  await close(app);

  const restored = await open();
  await openAddress(restored);
  await typeQuery(restored,address,"History Al");
  await suggestion(restored,label => label.endsWith(first));
  await accept(restored);
  await crumb(restored,first);
  proof.addressRecallAfterRestart = true;

  await hit(restored,"Home",w => w.x < 165);
  await typeQuery(restored,home,"zqt");
  await suggestion(restored,label => label === "zqtest");
  await accept(restored);
  await until(restored,w => w.some(x => x.label === home && x.state?.value === "zqtest") && resultIs(w,oldName));
  proof.homeRecallAfterRestart = true;

  await hit(restored,"Quick search",w => w.y < 60);
  await typeQuery(restored,launcher,"zqt");
  await suggestion(restored,label => label === "zqtest");
  await accept(restored);
  await until(restored,w => w.some(x => x.label === launcher && x.state?.value === "zqtest") &&
    w.some(x => x.enabled && x.label === oldName && x.state?.application === false));
  proof.sharedLauncherRecallWithoutActivation = true;

  await typeQuery(restored,launcher,"re:");
  const frame = await until(restored,w => w.some(x => x.painted && x.label === "The search pattern is invalid or too long."));
  assert(!frame.some(x => x.painted && x.label === "re:["),"Invalid query must not be restored as a suggestion");
  proof.invalidQueryExcluded = true;
  await perform(restored,"escape");
  await close(restored);
}

async function verifyWatch() {
  await verifyAdditionalRoot();
  proof.additionalRootAndPrivateIndex = true;
  const app = await open();
  await hit(app,"Home",w => w.x < 165);
  await hit(app,"Search workspace files");
  await perform(app,"query");
  await until(app,w => resultIs(w,oldName));

  const renamedAt = Date.now();
  await rename(join(deep,oldName),join(deep,newName));
  await until(app,w => resultIs(w,newName) && !resultIs(w,oldName));
  proof.renamedResultMs = Date.now() - renamedAt;
  assert(proof.renamedResultMs < 10000);

  const fresh = join(deep,"Thư mục mới");
  const createdAt = Date.now();
  await mkdir(fresh);
  await writeFile(join(fresh,nestedName),"new entry");
  await until(app,w => resultIs(w,nestedName));
  proof.createdSubtreeMs = Date.now() - createdAt;
  assert(proof.createdSubtreeMs < 10000);

  const rearmedAt = Date.now();
  await rename(join(fresh,nestedName),join(fresh,nestedRenamed));
  await until(app,w => resultIs(w,nestedRenamed) && !resultIs(w,nestedName));
  proof.renamedInNewSubtreeMs = Date.now() - rearmedAt;
  assert(proof.renamedInNewSubtreeMs < 10000);

  const deletedAt = Date.now();
  await unlink(join(fresh,nestedRenamed));
  await until(app,w => resultIs(w,newName) && !resultIs(w,nestedRenamed));
  proof.deletedResultMs = Date.now() - deletedAt;
  assert(proof.deletedResultMs < 10000);
  if (patterns) {
    const home = "Search workspace files";
    await typeQuery(app, home, "IMG_????.jpg | DOC12.txt");
    await until(app, w => resultIs(w, "IMG_é001.jpg") && resultIs(w, "DOC12.txt") &&
      !resultIs(w,"IMG_é0001.jpg") && !resultIs(w,newName));
    await typeQuery(app, home, "re:[");
    await until(app, w => w.some(x => x.painted && x.label === "The search pattern is invalid or too long.") &&
      !resultIs(w,"DOC12.txt"));
    proof.homePatternSearchAndError = true;
    await hit(app, "Quick search", w => w.y < 60);
    const launcher = "Find an app, file, or folder";
    await typeQuery(app, launcher, "regex:^DOC[0-9]{2}[.]txt$");
    await until(app, w => w.some(x => x.enabled && x.label === "DOC12.txt" && x.state?.application === false) &&
      !w.some(x => x.enabled && x.label === "DOC1.txt" && x.state?.application === false));
    await typeQuery(app, launcher, "re:[");
    await until(app, w => w.some(x => x.painted && x.label === "The search pattern is invalid or too long.") &&
      !w.some(x => x.enabled && x.label === "DOC12.txt" && x.state?.application === false));
    proof.launcherPatternSearchAndError = true;
    await perform(app,"escape");
  }
  await close(app);
  await writeFile(join(output,"search-watch-mcp.json"),JSON.stringify(proof,null,2));
  console.log("PASS external directory notifications and automatic native Home search refresh.");
}

async function verifyMachineScope() {
  assert(machineRoots.length >= 2, "Pass at least two disposable test volume roots");
  const prefix = "zqscope-" + process.pid + "-";
  const names = machineRoots.map((_, index) => prefix + index + ".txt");
  const markers = names.map((name, index) => join(machineRoots[index], name));
  const created = [];
  try {
    for (const marker of markers) {
      await writeFile(marker, "Tigr Files disposable search fixture", {flag:"wx"});
      created.push(marker);
    }
    const local = prefix + "workspace.txt";
    await writeFile(join(root, local), "Workspace result");
    const app = await open();
    const label = "Search local drives";
    const paused = widgets => widgets.some(w => w.painted && w.label.toLowerCase().includes("indexing paused"));
    const results = (widgets, name) => widgets.some(w => w.enabled && w.label === "Preview result " + name);
    await hit(app, "Home", w => w.x < 165);
    await typeQuery(app, "Search workspace files", prefix);
    await until(app, w => resultIs(w, local) && names.every(name => !results(w, name)));

    await hit(app, "Local drives");
    await until(app, w => w.some(x => x.label === label) && resultIs(w, local) && names.every(name => results(w, name)), 420);
    await hit(app, "Quick search", w => w.y < 60);
    await typeQuery(app, "Find an app, file, or folder", prefix);
    await until(app, w => names.every(name => w.some(x => x.enabled && x.label === name && x.state?.application === false)));
    await perform(app, "escape");
    if (indexControls) {
      await hit(app, "Index controls");
      await hit(app, "Refresh index");
      await hit(app, "Index controls");
      await hit(app, "Pause indexing");
      await until(app, w => paused(w) && names.every(name => results(w, name)));
    }
    await close(app);

    const reopened = await open();
    await hit(reopened, "Home", w => w.x < 165);
    await typeQuery(reopened, label, prefix);
    await until(reopened, w => resultIs(w, local) && names.every(name => results(w, name)), 220);
    if (indexControls) {
      await until(reopened, paused);
      const later = prefix + "after-pause.txt";
      const laterPath = join(machineRoots[1], later);
      await writeFile(laterPath, "Added while the index is paused", {flag:"wx"});
      created.push(laterPath);

      await hit(reopened, "Index controls");
      await hit(reopened, "Excluded folders…");
      await typeQuery(reopened, "Folder path to exclude", machineRoots[0]);
      await hit(reopened, "Exclude folder");
      await until(reopened, w => w.some(x => x.enabled && x.label.startsWith("Remove exclusion ")));
      await hit(reopened, "Close exclusions");
      await until(reopened, w => paused(w) && names.every(name => !results(w, name)) && !results(w, later));

      await hit(reopened, "Index controls");
      await hit(reopened, "Resume indexing");
      await until(reopened, w => !paused(w) && resultIs(w, local) && !results(w, names[0]) && results(w, names[1]) && results(w, later), 650);

      await hit(reopened, "Index controls");
      await hit(reopened, "Pause indexing");
      await hit(reopened, "Index controls");
      await hit(reopened, "Excluded folders…");
      const exclusions = await until(reopened, w => w.some(x => x.enabled && x.label.startsWith("Remove exclusion ")));
      const remove = exclusions.find(w => w.enabled && w.label.startsWith("Remove exclusion "));
      await hit(reopened, remove.label);
      await until(reopened, w => !w.some(x => x.enabled && x.label.startsWith("Remove exclusion ")));
      await hit(reopened, "Close exclusions");
      console.log("PASS pause during refresh, cached queries after restart, adding and removing exclusions, and resume.");
    }
    await hit(reopened, "Local drives");
    await until(reopened, w => w.some(x => x.label === "Search workspace files") &&
      resultIs(w, local) && names.every(name => !results(w, name)));
    await close(reopened);
    await writeFile(join(output,"machine-search-mcp.json"), JSON.stringify({roots:machineRoots, launcher:true, restart:true, workspaceOnly:true, indexControls},null,2));
    console.log("PASS local-drive search in Home and Quick search, restart, and return to workspace scope.");
  } finally {
    for (const marker of created) await unlink(marker);
  }
}

try {
  if (machineRoots.length) {
    await verifyMachineScope();
  } else if (inputHistory) {
    await verifyInputHistory();
    await writeFile(join(output,"input-history-mcp.json"),JSON.stringify(proof,null,2));
    console.log("PASS native address history and shared search suggestions across restart.");
  } else {
    await verifyWatch();
  }
} finally {
  for (const app of apps) if (app.child.exitCode === null) app.child.kill();
}

