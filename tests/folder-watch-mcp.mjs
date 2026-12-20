
import assert from "node:assert/strict";

import {spawn,execFile} from "node:child_process";
import {mkdtemp,mkdir,rename,unlink,writeFile} from "node:fs/promises";
import {join,resolve} from "node:path";
import {setTimeout as pause} from "node:timers/promises";
import {promisify} from "node:util";

const exec=promisify(execFile);
const args=process.argv.slice(2);
assert.equal(args.length,4,"Pass the packaged binary, native input helper, MCP adapter and evidence directory");
const [binary,helper,bridge,output]=args.map(x=>resolve(x));
const windows=process.platform==="win32";
const qa=await mkdtemp(join(output,"mcp-live-folder-"));
const root=join(qa,"workspace"), state=join(qa,"state");
const branch="A branch", nested="Inline child.txt";
await mkdir(join(root,branch),{recursive:true});
await writeFile(join(root,branch,nested),"child");
for (let i=0; i<120; i++) {
  await writeFile(join(root,"row-" + String(i).padStart(3,"0") + ".txt"),"row");
}
const apps=[];
async function open(location = root) {
  const child=spawn(binary,[location,"--inspect","0"],{windowsHide:true,stdio:["ignore","pipe","inherit"],env:{...process.env,TIGR_FILES_LANGUAGE:"en",LOCALAPPDATA:state,XDG_STATE_HOME:state}});
  const app={child,pid:child.pid,log:""};
  apps.push(app);
  child.stdout.on("data", chunk=>app.log += chunk);
  for(let i=0;i<100;i++) {
    const auth=app.log.match(/Inspector port (\d+) token ([a-f0-9]+)/);
    if(auth) {
      [app.port,app.token]=auth.slice(1);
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
  const args=[String(app.pid),action,String(x),String(y),...to.map(String)];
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

const main = w => w.x >= 184 && w.y >= 231;
const visible = (widgets,name) => widgets.some(w => w.enabled && w.label===name && main(w));
const selected = (widgets,name) => widgets.some(w => w.enabled && w.label===name && main(w) && w.state?.selected);
const scrollBar = widgets => widgets.find(w => w.label==="Scroll file list");
const proof = {};
try {
  const listing = await exec(binary,["--folder-worker",root,"","listing",""],{windowsHide:true,timeout:10000});
  const [type,stamp] = listing.stdout.split(/\r?\n/,1)[0].split("|");
  assert.equal(type,"listing");
  assert(stamp);
  await writeFile(join(root,"A new file.txt"),"born between listing and watch");
  const missed = await exec(binary,["--folder-watch",root,"",stamp],{windowsHide:true,timeout:7000});
  assert.equal(missed.stdout.trim(),"changed");
  proof.changedBetweenListingAndSubscription = true;

  const app = await open();
  await hit(app,"Workspace root");
  await hit(app,"Expand " + branch,main);
  await until(app,w => visible(w,nested));
  const firstChange = Date.now();
  await writeFile(join(root,"B new file.txt"),"another file");
  await until(app,w => visible(w,"B new file.txt") && visible(w,nested));
  proof.addedWhileBranchStayedExpandedMs = Date.now()-firstChange;

  await perform(app,"scroll-down",420,390);
  const scrolled = await until(app,w => {
    const bar = scrollBar(w);
    return bar?.state.offset_pixels > 60 && bar.state.target_pixels === bar.state.offset_pixels;
  });
  const originalOffset=scrollBar(scrolled).state.offset_pixels;
  const candidates = scrolled.filter(w => w.enabled && /^row-\d{3}\.txt$/.test(w.label) && w.y > 300 && w.y < 500);
  assert(candidates.length >= 2);
  const kept = candidates[0].label;
  const removed = candidates[1].label;
  await hit(app,kept,main);
  await hit(app,removed,main,"ctrl-click");
  await until(app,w => selected(w,kept) && selected(w,removed));

  const renamed = removed.replace(".txt"," renamed.txt");
  const editedAt = Date.now();
  await rename(join(root,removed),join(root,renamed));
  await writeFile(join(root,kept),Buffer.alloc(7168,65));
  const final = await until(app,w => {
    const row = w.find(x => x.painted && x.label===kept && main(x));
    return row && visible(w,renamed) && !visible(w,removed) && selected(w,kept) &&
      !selected(w,renamed) && w.some(x => x.painted && x.label==="7 KB" && x.y===row.y);
  });
  assert.equal(scrollBar(final).state.offset_pixels,originalOffset);
  proof.keptSelectionAndScrollAfterRenameMs = Date.now()-editedAt;
  proof.offsetPixels = originalOffset;

  await unlink(join(root,kept));
  await until(app,w => !visible(w,kept) && visible(w,renamed));
  proof.deletedSelectionDisappeared = true;

  await perform(app,"scroll-up",420,390);
  await perform(app,"scroll-up",420,390);
  await until(app,w => scrollBar(w)?.state.offset_pixels === 0);
  await hit(app,"Split view",w => w.y<114);
  const both = (widgets,name) => widgets.filter(w => w.enabled && w.label===name && main(w)).length === 2;
  await until(app,w => both(w,"B new file.txt"));
  await writeFile(join(root,"C two panes.txt"),"refreshed in both panes");
  await until(app,w => both(w,"C two panes.txt"));
  proof.bothOpenPanesRefreshed = true;

  await close(app);
  await writeFile(join(output,"folder-watch-mcp.json"),JSON.stringify(proof,null,2));
  console.log("PASS watched visible file list with retained scroll, selections and open branches.");
} finally {
  for (const app of apps) if (app.child.exitCode === null) app.child.kill();
}
