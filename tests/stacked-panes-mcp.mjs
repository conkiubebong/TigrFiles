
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
const testSwap = process.env.TIGR_TEST_SWAP_PANES === "1";
const qa=await mkdtemp(join(output,"mcp-stacked-panes-"));
const root=join(qa,"workspace"), state=join(qa,"state");
await mkdir(join(root, "Second"), {recursive:true});
await writeFile(join(root, "main-only.txt"), "main pane data");
await writeFile(join(root, "Second", "bottom-only.txt"), "secondary pane data");
for (let index = 0; index < 32; ++index) {
  const name = "row-" + String(index).padStart(2, "0") + ".txt";
  await writeFile(join(root, name), "top directory");
  await writeFile(join(root, "Second", name), "bottom directory");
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

const proof = {};
const barLabel = "Scroll file list";
const splitHeight = "Split pane height";
const splitWidth = "Split pane width";

const widget = (widgets, name, which = () => true) => widgets.find(w => w.enabled && w.label === name && which(w));
const row = (widgets, name) => widget(widgets, name, item => item.y > 195 && typeof item.state?.selected === "boolean");
const stacked = widgets => {
  const divider = widget(widgets, splitHeight);
  const top = row(widgets, "main-only.txt");
  const bottom = row(widgets, "bottom-only.txt");
  return divider && top && bottom && Math.abs(top.x - bottom.x) <= 8 && top.y < divider.y && bottom.y > divider.y;
};
const side = widgets => {
  const divider = widget(widgets, splitWidth);
  const top = row(widgets, "main-only.txt");
  const bottom = row(widgets, "bottom-only.txt");
  return divider && top && bottom && top.x < divider.x && bottom.x > divider.x;
};
async function scroll(app, x, y, down) {
  if (windows) await perform(app, "wheel", x, y, (down ? -360 : 360) & 65535);
  else await perform(app, down ? "scroll-down" : "scroll-up", x, y);
}
async function axis(app, name) {
  await hit(app, "View", w => w.y < 180);
  await hit(app, name);
}

try {
  const app = await open();
  await hit(app, "Workspace root");
  await hit(app, "Split view");
  await hit(app, "Second", w => w.x > 550 && w.y >= 231, "double");
  const first = await until(app, side);
  const originalWidth = widget(first, splitWidth).x;

  await axis(app, "Stack panes");
  const initial = await until(app, stacked);
  const divider = widget(initial, splitHeight);
  const [gripX, gripY] = center(divider);
  await perform(app, "drag-to", gripX, gripY, gripX, gripY + 30);
  const resized = await until(app, w => stacked(w) && widget(w, splitHeight).y > divider.y + 12);
  const resizedY = widget(resized, splitHeight).y;
  proof.verticalDividerMoved = resizedY - divider.y;

  const lowerRow = row(resized, "bottom-only.txt");
  await scroll(app, lowerRow.x + 90, lowerRow.y + 10, true);
  await until(app, w => widget(w, barLabel, x => x.y > resizedY)?.state?.offset_pixels >= 96);
  assert.equal(widget(await rpc(app), barLabel, x => x.y < resizedY).state.offset_pixels, 0);
  await scroll(app, lowerRow.x + 90, lowerRow.y + 10, false);
  await until(app, stacked);
  proof.stackedScrollStaysInHoveredPane = true;

  await hit(app, "Grid", w => w.y > resizedY);
  await until(app, w => widget(w, "Grid", x => x.y > resizedY)?.state?.selected === true &&
    w.some(x => x.enabled && x.label === "bottom-only.txt" && x.y > resizedY));
  await hit(app, "Columns", w => w.y > resizedY);
  await until(app, w => widget(w, "Browse in columns", x => x.y > resizedY) &&
    w.some(x => x.painted && x.label === "bottom-only.txt" && x.y > resizedY));
  await hit(app, "Details", w => w.y > resizedY);
  await until(app, stacked);
  proof.bottomViewControlsUseStackedCoordinates = true;

  await axis(app, "Place panes side by side");
  const beside = await until(app, side);
  assert.equal(widget(beside, splitWidth).x, originalWidth);
  await axis(app, "Stack panes");
  const returned = await until(app, stacked);
  assert.equal(widget(returned, splitHeight).y, resizedY);
  proof.eachAxisRetainsOwnPosition = true;

  if (testSwap) {
    await hit(app, "workspace", tab("workspace"), "right");
    await hit(app, "Pin tab");
    await hit(app, "bottom-only.txt", w => w.y > resizedY);
    await hit(app, "Grid", w => w.y > resizedY);
    await until(app, w => row(w, "bottom-only.txt")?.state?.selected &&
      w.some(x => x.painted && x.label === "secondary pane data"));
    await axis(app, "Swap panes");
    const swapped = await until(app, w => {
      const first = row(w, "bottom-only.txt");
      const second = row(w, "main-only.txt");
      return first && first.y < resizedY && first.state.selected && second && second.y > resizedY &&
        widget(w, "Grid", x => x.y < 180)?.state?.selected &&
        w.some(x => tab("Second")(x) && x.state.selected && x.state.pinned) &&
        w.some(x => x.painted && x.label === "secondary pane data");
    });
    assert.equal(widget(swapped, splitHeight).y, resizedY);
    proof.swapKeepsPinLayoutSelectionAndPreview = true;

    await hit(app, "←", w => w.y < 113);
    await until(app, w => w.some(x => tab("workspace")(x) && x.state.selected && x.state.pinned));
    await hit(app, "→", w => w.y < 113);
    await until(app, w => w.some(x => tab("Second")(x) && x.state.selected) && row(w, "bottom-only.txt"));
    proof.swapKeepsNavigationHistory = true;

    await axis(app, "Place panes side by side");
    await until(app, w => {
      const divider = widget(w, splitWidth);
      return divider && row(w, "bottom-only.txt")?.x < divider.x && row(w, "main-only.txt")?.x > divider.x;
    });
    await axis(app, "Swap panes");
    const restoredSides = await until(app, side);
    assert.equal(widget(restoredSides, splitWidth).x, originalWidth);
    proof.swapWorksSideBySide = true;
    await axis(app, "Stack panes");
    await until(app, stacked);
  }

  await hit(app, "workspace", tab("workspace"), "right");
  await hit(app, "Duplicate tab");
  const duplicate = await until(app, w => stacked(w) && tabs(w).length === 2);
  assert.equal(widget(duplicate, splitHeight).y, resizedY);
  await close(app);

  const reopened = await open();
  const restored = await until(reopened, w => stacked(w) && tabs(w).length === 2);
  assert.equal(widget(restored, splitHeight).y, resizedY);
  await hit(reopened, "workspace", w => tab("workspace")(w) && !w.state.selected);
  await until(reopened, w => stacked(w) && widget(w, splitHeight).y === resizedY);
  await close(reopened);
  proof.bothTabsRestoreLayoutAndDivider = true;

  await writeFile(join(output, "stacked-panes-mcp.json"), JSON.stringify(proof, null, 2));
  console.log("PASS stacked layout, divider, independent scrolling, lower-pane views, duplication and session restore.");
} finally {
  for (const app of apps) if (app.child.exitCode === null) app.child.kill();
}
