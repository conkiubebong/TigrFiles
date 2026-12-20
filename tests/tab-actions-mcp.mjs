
import assert from "node:assert/strict";
import {spawn,execFile} from "node:child_process";
import {mkdtemp,mkdir,writeFile} from "node:fs/promises";
import {join,resolve} from "node:path";
import {setTimeout as pause} from "node:timers/promises";
import {promisify} from "node:util";
import {singleEntryZip} from "./zip-fixture.mjs";

const exec=promisify(execFile);
const inputs=process.argv.slice(2);
assert.equal(inputs.length,4,"Pass the packaged binary, native input helper, MCP adapter and evidence directory");
const [binary,helper,bridge,output]=inputs.map(x=>resolve(x));
const windows=process.platform==="win32";
const qa=await mkdtemp(join(output,"mcp-tab-actions-"));
const root=join(qa,"workspace"), state=join(qa,"state");
await mkdir(join(root,"Notes","Inner"),{recursive:true});
await writeFile(join(root,"Notes","main-only.txt"),"main pane data");
await writeFile(join(root,"Notes","Inner","secondary.txt"),"secondary pane data");
await writeFile(join(root,"collection.zip"),singleEntryZip("inside.txt",Buffer.from("ZIP tab fixture"),{deflate:true}));
const apps=[];
async function x11id() {
  const reply=await exec(helper,["0","id","0","0"],{timeout:5000});
  return reply.stdout.trim();
}
async function open() {
  const child=spawn(binary,[root,"--inspect","0"],{windowsHide:true,stdio:["ignore","pipe","inherit"],env:{...process.env,TIGR_FILES_LANGUAGE:"en",LOCALAPPDATA:state,XDG_STATE_HOME:state}});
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
  return JSON.parse(response.result.content[0].text);
}
async function until(app, match) {
  let widgets;
  for(let i=0;i<28;i++) {
    widgets=(await rpc(app)).widgets;
    if(match(widgets)) return widgets;
    await pause(125);
  }
  throw Error("Expected native state: "+JSON.stringify(widgets.filter(x=>x.enabled).map(x=>[x.label,x.role,x.x,x.y,x.state])));
}
async function perform(app,action,x=0,y=0,...to) {
  const args=[String(windows?app.pid:app.xid),action,String(x),String(y),...to.map(String)];
  if(windows) await exec("powershell.exe",["-NoProfile","-ExecutionPolicy","Bypass","-File",helper,...args],{windowsHide:true,timeout:20000});
  else await exec(helper,args,{timeout:10000});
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

async function command(app, tabName, title) {
  await hit(app, tabName, tab(tabName), "right");
  await hit(app, title);
}

async function columnText(app, title) {
  for (let attempt = 0; attempt < 35; attempt++) {
    const tree = await rpc(app);
    const column = tree.widgets.find(w => w.label === "Browse in columns");
    const text = column && tree.texts.find(t => t.text === title && t.x >= column.x
      && t.x < column.x + column.w && t.y >= column.y && t.y < column.y + column.h);
    if (text) return {column, text};
    await pause(125);
  }
  throw Error(`Column text did not appear for ${title}`);
}

async function clickColumn(app, title) {
  const {column, text} = await columnText(app, title);
  await perform(app, "click", Math.max(column.x + 1, text.x - 11), text.y + 4);
}

async function close(app) {
  await perform(app, "close");
  if (app.child) {
    for (let attempt = 0; attempt < 35 && app.child.exitCode === null; attempt++) await pause(100);
    assert.equal(app.child.exitCode, 0);
  } else {
    for (let attempt = 0; attempt < 35; attempt++) {
      try { process.kill(app.pid, 0); }
      catch (error) {
        if (error.code !== "ESRCH") throw error;
        app.closed = true;
        return;
      }
      await pause(100);
    }
    throw Error("Detached tab window did not close");
  }
  app.closed = true;
}

async function detachedFrom(source) {
  for (let attempt = 0; attempt < 80; attempt++) {
    const ready = source.log.match(/Detached Tab window ready (\d+) Inspector port (\d+) token ([a-f0-9]+)/);
    if (ready) {
      const [,pid,port,token] = ready;
      const app = {pid:Number(pid),port,token};
      apps.push(app);
      if (!windows) app.xid = await x11id();
      return app;
    }
    await pause(125);
  }
  throw Error("Detached tab window did not acknowledge its first frame");
}

const names = widgets => tabs(widgets).map(w => w.label);
const matching = (...expected) => widgets => JSON.stringify(names(widgets)) === JSON.stringify(expected);
const pinOrder = (...expected) => widgets => tabs(widgets).map(w => `${w.state.pinned ? "+" : "-"}${w.label}`).join("|") === expected.join("|");
const selected = name => widget => tab(name)(widget) && widget.state.selected;
const main = widget => widget.x >= 184 && widget.x < 550;
const second = widget => widget.x >= 550;
const proof = {};

try {
  const app = await open();
  await hit(app, "+");
  await hit(app, "Notes", w => w.x < 184 && w.y >= 260);
  await hit(app, "Split view");
  await hit(app, "Inner", w => second(w) && w.y >= 180, "double");
  await until(app, w => w.some(x => x.label === "secondary.txt" && second(x)));
  await hit(app, "View", main);
  await hit(app, "Tiles");
  await hit(app, "View", second);
  await hit(app, "Content");
  await hit(app, "main-only.txt", w => main(w) && w.h === 63);
  await command(app, "Notes", "Duplicate tab");

  const duplicated = await until(app, w => matching("workspace", "Notes", "Notes")(w)
    && tabs(w)[2].state.selected
    && w.some(x => x.enabled && x.label === "main-only.txt" && main(x) && x.h === 63 && x.state?.selected)
    && w.some(x => x.enabled && x.label === "secondary.txt" && second(x) && x.h === 79));
  proof.duplicatedSelection = duplicated.some(x => x.label === "main-only.txt" && x.state?.selected);
  proof.twoPaneLayouts = true;
  await hit(app, "←", w => w.y < 113 && w.x < 550);
  await until(app, matching("workspace", "Notes", "workspace"));
  await hit(app, "→", w => w.y < 113 && w.x < 550);
  await until(app, matching("workspace", "Notes", "Notes"));
  proof.duplicatedHistory = true;
  await hit(app, "Inner", w => main(w) && w.h === 63, "double");
  await until(app, w => matching("workspace", "Notes", "Inner")(w) && w.some(selected("Inner")));

  await command(app, "Notes", "Close tabs to the right");
  await until(app, w => matching("workspace", "Notes")(w) && w.some(selected("Notes")));
  await command(app, "Notes", "Reopen closed tab");
  await until(app, w => matching("workspace", "Notes", "Inner")(w) && w.some(selected("Inner")));
  proof.closedRightAndRestored = true;

  await command(app, "Notes", "Close other tabs");
  await until(app, matching("Notes"));
  await command(app, "Notes", "Reopen closed tab");
  await until(app, matching("workspace", "Notes"));
  await command(app, "Notes", "Reopen closed tab");
  await until(app, matching("workspace", "Notes", "Inner"));
  proof.closeOtherAndOrderRestored = true;

  await command(app, "Notes", "Close tab");
  await until(app, matching("workspace", "Inner"));
  await command(app, "Inner", "Reopen closed tab");
  await until(app, w => matching("workspace", "Notes", "Inner")(w) && w.some(selected("Notes")));
  proof.singleClosedRestoredAtIndex = true;
  await hit(app, "←", w => w.y < 113 && w.x < 550);
  await until(app, matching("workspace", "workspace", "Inner"));
  await hit(app, "→", w => w.y < 113 && w.x < 550);
  await until(app, matching("workspace", "Notes", "Inner"));
  proof.navigationUnchanged = true;

  await hit(app, "workspace", tab("workspace"));
  await hit(app, "Workspace root");
  await hit(app, "Columns");
  await clickColumn(app, "collection.zip");
  await clickColumn(app, "inside.txt");
  await command(app, "workspace", "Duplicate tab");
  await until(app, w => matching("workspace", "workspace", "Notes", "Inner")(w)
    && tabs(w)[1].state.selected);
  await columnText(app, "inside.txt");
  proof.zipColumnTrail = true;
  await close(app);
  const restarted = await open();
  await until(restarted, w => matching("workspace", "workspace", "Notes", "Inner")(w) && tabs(w)[1].state.selected);
  await columnText(restarted, "inside.txt");
  proof.restoredSession = true;

  await command(restarted, "Notes", "Pin tab");
  await command(restarted, "Inner", "Pin tab");
  const pinned = await until(restarted, w => pinOrder("+Notes", "+Inner", "-workspace", "-workspace")(w)
    && tabs(w)[3].state.selected && tabs(w)[0].w < tabs(w)[2].w);
  assert(!pinned.some(w => w.label === "Close tab Notes"), "Pinned tabs should have no inline close button");
  proof.compactPinsKeepActiveTab = true;
  await perform(restarted, "drag-to", ...center(tabs(pinned)[0]), ...center(tabs(pinned)[3]));
  await until(restarted, pinOrder("+Inner", "+Notes", "-workspace", "-workspace"));
  proof.reorderKeepsPinBoundary = true;

  await command(restarted, "workspace", "Close other tabs");
  await until(restarted, pinOrder("+Inner", "+Notes", "-workspace"));
  await command(restarted, "Notes", "Duplicate tab");
  await until(restarted, pinOrder("+Inner", "+Notes", "-Notes", "-workspace"));
  await command(restarted, "Inner", "Unpin tab");
  await until(restarted, pinOrder("+Notes", "-Inner", "-Notes", "-workspace"));
  await command(restarted, "Inner", "Pin tab");
  await command(restarted, "Inner", "Close tab");
  await until(restarted, pinOrder("+Notes", "-Notes", "-workspace"));
  await command(restarted, "workspace", "Reopen closed tab");
  await until(restarted, pinOrder("+Notes", "+Inner", "-Notes", "-workspace"));
  proof.pinsSurviveBulkCloseAndReopen = true;
  await close(restarted);

  const savedPins = await open();
  await until(savedPins, pinOrder("+Notes", "+Inner", "-Notes", "-workspace"));
  proof.restoredPins = true;
  await command(savedPins, "Inner", "Move tab to new window");
  const detached = await detachedFrom(savedPins);
  await until(detached, pinOrder("+Inner"));
  await until(savedPins, pinOrder("+Notes", "-Notes", "-workspace"));
  await hit(detached, "+");
  await until(detached, w => tabs(w).length === 2 && tabs(w)[0].state.pinned && !tabs(w)[1].state.pinned);
  await command(detached, "Inner", "Move tab to open window…");
  const peer = (await until(detached, w => w.some(x => x.enabled && x.label.endsWith(` · ${savedPins.pid}`))))
    .find(x => x.enabled && x.label.endsWith(` · ${savedPins.pid}`));
  await perform(detached, "click", ...center(peer));
  await until(savedPins, pinOrder("+Notes", "+Inner", "-Notes", "-workspace"));
  await until(detached, w => tabs(w).length === 1 && !tabs(w)[0].state.pinned);
  proof.pinFollowsWindowMoves = true;
  await close(detached);
  await close(savedPins);
  await writeFile(join(output, "tab-actions-mcp.json"), JSON.stringify(proof, null, 2));
  console.log("PASS MCP tab duplication, close and reopen order, persistent pins, and pin transfer between windows.");
} finally {
  for (const app of apps) {
    if (!app.closed) {
      try { process.kill(app.pid); } catch {}
    }
  }
}
