
import assert from "node:assert/strict";
import {spawn,execFile} from "node:child_process";
import {mkdtemp,mkdir,writeFile} from "node:fs/promises";
import {join,resolve} from "node:path";
import {setTimeout as pause} from "node:timers/promises";
import {promisify} from "node:util";
const exec=promisify(execFile);
const args=process.argv.slice(2);
assert.equal(args.length,4,"Pass the packaged binary, native input helper, MCP adapter and evidence directory");
const [binary,helper,bridge,output]=args.map(x=>resolve(x));
const windows=process.platform==="win32";
const testLastTab = process.env.TIGR_TEST_LAST_TAB === "1";
const qa=await mkdtemp(join(output,"mcp-tab-cross-root-"));
const root=join(qa,"workspace"), state=join(qa,"state");
const childRoot=join(root,"Nested workspace");
const otherRoot=join(qa,"workspace-other");
await mkdir(join(root,"Outside"),{recursive:true});
await mkdir(otherRoot);
await mkdir(join(childRoot,"Notes","Inner"),{recursive:true});
await writeFile(join(childRoot,"Notes","main-only.txt"),"main pane data");
await writeFile(join(childRoot,"Notes","Inner","secondary.txt"),"secondary pane data");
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
      if(!windows) app.xid=await x11id();
      return app;
    }
    await pause(65);
  }
  throw Error("No inspector for source window");
}
async function rpc(app) {
  const peer=spawn(process.execPath,[bridge,app.port,app.token],{windowsHide:true,stdio:["pipe","pipe","inherit"]});
  let reply="";
  peer.stdout.on("data",chunk=>reply+=chunk);
  const done=new Promise(ok=>peer.on("close",ok));
  peer.stdin.end(JSON.stringify({jsonrpc:"2.0",id:1,method:"initialize",params:{protocolVersion:"2025-06-18"}})+"\n"+JSON.stringify({jsonrpc:"2.0",id:2,method:"tools/call",params:{name:"ui.inspect_tree",arguments:{}}})+"\n");
  assert.equal(await done,0);
  const response=JSON.parse(reply.trim().split(/\r?\n/).at(-1));
  assert(!response.result.isError,JSON.stringify(response.result));
  const snapshot = JSON.parse(response.result.content[0].text);
  return [...snapshot.widgets, ...snapshot.texts.map(run => ({...run,label:run.text,painted:true}))];
}
async function until(app, match) {
  let widgets;
  for(let i=0;i<28;i++) {
    widgets=await rpc(app);
    if(match(widgets)) return widgets;
    await pause(125);
  }
  throw Error("Expected native state: "+JSON.stringify(widgets.filter(x=>x.enabled).map(x=>[x.label,x.role,x.x,x.y,x.state])));
}
async function perform(app,action,x=0,y=0,...to) {
  const args=[String(windows?app.pid:app.xid),action,String(x),String(y),...to.map(value => String(windows ? value & 65535 : value))];
  const result = windows
    ? await exec("powershell.exe",["-NoProfile","-ExecutionPolicy","Bypass","-File",helper,...args],{windowsHide:true,timeout:20000})
    : await exec(helper,args,{timeout:10000});
  return result.stdout.trim();
}
const center=w=>[w.x+Math.floor(w.w/2),w.y+Math.floor(w.h/2)];
const onStrip=w=>w.y===18 && Object.hasOwn(w.state??{},"selected");
const tab=(name)=>w=>onStrip(w) && w.label===name;
const tabs=items=>items.filter(onStrip);
async function hit(app,label,extra=()=>true,action="click") {
  const match=w=>w.enabled && w.label===label && extra(w);
  const widgets=await until(app,w=>w.some(match));
  await perform(app,action,...center(widgets.find(match)));
}
async function close(app) {
  await perform(app, "close");
  await exited(app);
}
async function exited(app) {
  for (let i = 0; i < 35 && app.child.exitCode === null; ++i) await pause(100);
  assert.equal(app.child.exitCode, 0);
}

const peer = (app, w) => w.enabled && w.label.endsWith(` · ${app.pid}`);
const proof = {};

async function move(app, name, target, outside) {
  await hit(app, name, tab(name), "right");
  await hit(app, "Move tab to open window…");
  const widgets = await until(app, w => w.some(x => peer(target, x)));
  if (outside) assert(!widgets.some(x => peer(outside, x)), "A neighboring but unrelated root cannot receive tabs");
  await perform(app, "click", ...center(widgets.find(x => peer(target, x))));
}

const bothPanes = w => w.some(x => x.enabled && x.label === "main-only.txt" && x.x >= 184 && x.x < 550)
  && w.some(x => x.enabled && x.label === "secondary.txt" && x.x >= 550);

try {
  const child = await open(childRoot);
  const parent = await open(root);
  const unrelated = await open(otherRoot);
  await hit(child, "+");
  await hit(child, "Notes", w => w.x < 184 && w.y >= 260);
  await hit(child, "Split view");
  await hit(child, "Inner", w => w.x >= 550 && w.y >= 180, "double");
  await until(child, bothPanes);
  await hit(child, "main-only.txt", w => w.x >= 184 && w.x < 550);
  await hit(child, "Notes", tab("Notes"), "right");
  await hit(child, "Pin tab");

  await move(child, "Notes", parent, unrelated);
  await until(child, w => tabs(w).length === 1 && !w.some(tab("Notes")));
  const received = await until(parent, w => tabs(w).length === 2 && tabs(w)[0].label === "Notes"
    && tabs(w)[0].state.pinned && bothPanes(w)
    && w.some(x => x.label === "main-only.txt" && x.state?.selected));
  assert.equal(tabs(received)[1].label, "workspace");
  proof.parentReceivesPinnedSplitWithSelection = true;

  await hit(parent, "←", w => w.y < 113);
  await until(parent, w => w.some(tab("Nested workspace")) && w.some(x => x.label === "secondary.txt" && x.x >= 550));
  await hit(parent, "→", w => w.y < 113);
  await until(parent, w => w.some(tab("Notes")) && bothPanes(w));
  proof.historyRebased = true;

  await move(parent, "Notes", child, unrelated);
  await until(parent, w => tabs(w).length === 1 && tabs(w)[0].label === "workspace");
  await until(child, w => tabs(w).length === 2 && tabs(w)[0].label === "Notes" && tabs(w)[0].state.pinned && bothPanes(w));
  proof.narrowerWorkspaceReceivesCompatibleTab = true;

  await hit(parent, "+");
  await hit(parent, "Outside", w => w.x < 184 && w.y >= 260);
  if (testLastTab) {
    await hit(parent, "Close tab workspace");
    await until(parent, w => tabs(w).length === 1 && w.some(tab("Outside")));
  }
  await move(parent, "Outside", child, unrelated);
  await until(parent, w => w.some(tab("Outside")) && w.some(x => x.painted && x.label.includes("The window did not accept the tab.")));
  assert.equal(tabs(await rpc(child)).length, 2);
  proof.outsidePathRefusalLeavesBothWindows = true;
  proof.unrelatedWindowHidden = true;

  if (testLastTab) {
    proof.lastTabRefusedLeavesSourceOpen = true;

    await hit(child, "Close tab Nested workspace");
    await until(child, w => tabs(w).length === 1 && w.some(tab("Notes")));
    await move(child, "Notes", parent, unrelated);
    await until(parent, w => tabs(w).length === 2 && tabs(w)[0].label === "Notes" &&
      tabs(w)[0].state.pinned && bothPanes(w));
    await exited(child);
    proof.lastTabMenuMergeClosesSource = true;

    const same = await open(root);
    const initial = await until(same, w => tabs(w).length === 1 && w.some(tab("workspace")));
    await perform(parent, "place", windows ? 25 : 0, windows ? 220 : 0);
    await perform(same, "place", windows ? 40 : 0, windows ? 415 : 205);
    const [sx, sy] = (await perform(same, "origin")).split(/\s+/).map(Number);
    const [dx, dy] = (await perform(parent, "origin")).split(/\s+/).map(Number);
    const hitX = dx + 320;
    const hitY = dy + 33;
    if (windows) {
      await perform(same, "activate");
      const hit = await perform(same, "inspect-drop", hitX, hitY);
      assert(hit.includes("pid=" + parent.pid + " ") && hit.includes("marked=True"), hit);
    }
    await perform(same, "drag-to", ...center(tabs(initial)[0]), hitX - sx, hitY - sy);
    await until(parent, w => tabs(w).length === 3 && w.some(tab("workspace")));
    await exited(same);
    proof.lastTabDragClosesSourceAtSameRoot = true;
  }

  await close(unrelated);
  if (child.child.exitCode === null) await close(child);
  await close(parent);
  if (testLastTab) {
    const reopened = await open();
    await until(reopened, w => tabs(w).length === 3 && w.some(tab("Notes")) &&
      w.some(tab("Outside")) && w.some(tab("workspace")));
    await close(reopened);
    proof.survivingSessionRestoresAllTabs = true;
  }
  await writeFile(join(output, "tab-cross-root-mcp.json"), JSON.stringify(proof, null, 2));
  console.log("PASS MCP nested workspace tab transfer in both directions, filesystem boundaries and source retention.");
} finally {
  for (const app of apps) if (!app.closed && app.child.exitCode === null) app.child.kill();
}
