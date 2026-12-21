import assert from "node:assert/strict";
import {execFile, spawn} from "node:child_process";
import {mkdir, mkdtemp, readFile, rename, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {createInterface} from "node:readline";
import {setTimeout as pause} from "node:timers/promises";
import {promisify} from "node:util";

const exec = promisify(execFile);
const [binary, helper, adapter, output] = process.argv.slice(2).map(path => resolve(path));
assert(output, "Pass the binary, native input helper, MCP adapter and evidence directory");
const windows = process.platform === "win32";
const collections = process.env.TIGR_TEST_TAG_VIEWS === "1";
const dragTags = process.env.TIGR_TEST_TAG_DROP === "1";
const qa = await mkdtemp(join(output,"tags-mcp-"));
const root = join(qa,"workspace"), state = join(qa,"state");
const original = "Tài liệu thử.txt";
const changed = "zqtest";
await mkdir(root);
await writeFile(join(root,original),"tagged text");
await mkdir(join(root,"Other folder"));

const apps = [];
async function open() {
  const child = spawn(binary,[root,"--inspect","0"],{windowsHide:true,stdio:["ignore","pipe","inherit"],env:{
    ...process.env, TIGR_FILES_LANGUAGE:"en", LOCALAPPDATA:state, XDG_STATE_HOME:state
  }});
  const app = {child, log:""};
  apps.push(app);
  child.stdout.on("data", chunk => app.log += chunk);
  for (let i=0; i<100; ++i) {
    const auth = app.log.match(/Inspector port (\d+) token ([a-f0-9]+)/);
    if (auth) {
      app.id = windows ? child.pid : (await exec(helper,["0","id","0","0"],{timeout:5000})).stdout.trim();
      app.bridge = spawn(process.execPath,[adapter,...auth.slice(1)],{windowsHide:true,stdio:["pipe","pipe","inherit"]});
      app.messages = createInterface({input:app.bridge.stdout})[Symbol.asyncIterator]();
      app.bridge.stdin.write(JSON.stringify({jsonrpc:"2.0",id:1,method:"initialize",params:{protocolVersion:"2025-06-18"}})+"\n");
      assert.equal(JSON.parse((await app.messages.next()).value).id,1);
      return app;
    }
    await pause(70);
  }
  throw new Error("Could not open the native inspector");
}

async function inspect(app) {
  app.bridge.stdin.write(JSON.stringify({jsonrpc:"2.0",id:2,method:"tools/call",params:{name:"ui.inspect_tree",arguments:{}}})+"\n");
  const {result} = JSON.parse((await app.messages.next()).value);
  assert(!result.isError, JSON.stringify(result));
  return JSON.parse(result.content[0].text);
}

async function until(app, predicate) {
  let snapshot;
  for (let attempt=0; attempt<32; ++attempt) {
    snapshot = await inspect(app);
    const result = predicate(snapshot);
    if (result) return result;
    await pause(100);
  }
  throw new Error(JSON.stringify(snapshot.widgets.map(w => [w.label,w.x,w.y,w.state])));
}

async function input(app, action, x=0, y=0, ...end) {
  const args = [String(app.id),action,String(x),String(y),...end.map(String)];
  if (windows) await exec("powershell.exe",["-NoProfile","-ExecutionPolicy","Bypass","-File",helper,...args],{windowsHide:true,timeout:20000});
  else await exec(helper,args,{timeout:8000});
}

async function click(app, label, condition = () => true, action = "click") {
  const find = s => s.widgets.find(w => w.enabled && w.label === label && condition(w));
  let position;
  const widget = await until(app, s => {
    const item = find(s);
    const current = item ? [item.x,item.y,item.w,item.h].join() : "";
    if (current && position === current) return item;
    position = current;
    return null;
  });
  await input(app,action,widget.x+Math.floor(widget.w/2),widget.y+Math.floor(widget.h/2));
}

async function close(app) {
  await input(app,"close");
  for (let attempt=0; attempt<40 && app.child.exitCode===null; ++attempt) await pause(100);
  assert.equal(app.child.exitCode,0);
  app.bridge.stdin.end();
}

const fileRow = w => w.x >= 184 && w.y >= 228;
const isTab = w => w.y === 18 && typeof w.state?.selected === "boolean";
const tagged = (snapshot,name) => snapshot.widgets.find(w => w.label===name && fileRow(w) && w.state?.tag_colors===1);
try {
  let app = await open();
  await click(app,"Workspace root");
  await click(app,original,fileRow,"right");
  await click(app,"Assign or remove tags…");
  await click(app,"Create and assign tag…");
  await click(app,"Tag name");
  await until(app,s => s.widgets.some(w => w.label==="Tag name" && w.focused));
  await input(app,"query");
  await until(app,s => s.widgets.some(w => w.label==="Tag name" && w.state?.value==="zqtest"));
  await click(app,"Tag color");
  await click(app,"Blue");
  await click(app,"Save tag");
  await until(app,s => s.texts.some(run => run.text==="zqtest  ·  Blue"));
  await click(app,"Close file tags");
  await until(app,s => tagged(s,original));

  if (collections) {
    await click(app,"File tags",w => w.x<184);
    await click(app,"zqtest",w => w.x>=330 && w.y>=150);
    await click(app,"Open tag in new tab");
    await until(app,s => s.widgets.some(w => isTab(w) && w.label==="zqtest" && w.state.selected) &&
      tagged(s,original) && !s.widgets.some(w => fileRow(w) && w.label==="Other folder"));
    await click(app,"Grid");
    await until(app,s => s.widgets.some(w => w.label==="Grid" && w.state?.selected) &&
      s.widgets.some(w => w.label===original && w.state?.tag_colors===1));
    await click(app,"Columns");
    await until(app,s => s.widgets.some(w => w.label==="Browse in columns") &&
      s.texts.some(run => run.text===original && run.x>=184));
    await click(app,"Details");

    await click(app,"File tags",w => w.x<184);
    await click(app,"zqtest",w => w.x>=330 && w.y>=150);
    await click(app,"Open in other pane");
    await until(app,s => s.widgets.filter(w => w.label===original && w.state?.tag_colors===1).length===2);
    await click(app,"Split view");
    await click(app,"workspace",isTab);
    await click(app,"File tags",w => w.x<184);
    await click(app,"zqtest",w => w.x>=330 && w.y>=150);
    await click(app,"Open in this pane");
    await until(app,s => tagged(s,original) && !s.widgets.some(w => fileRow(w) && w.label==="Other folder"));
    await click(app,"←");
    await until(app,s => s.widgets.some(w => isTab(w) && w.label==="workspace" && w.state.selected));
    await click(app,"→");
    await until(app,s => tagged(s,original) && !s.widgets.some(w => fileRow(w) && w.label==="Other folder"));
    await click(app,"←");
    await until(app,s => s.widgets.some(w => isTab(w) && w.label==="workspace" && w.state.selected));
  }

  await click(app,original,fileRow,"right");
  await click(app,"Rename…");
  await click(app,"New name");
  await input(app,"key",windows ? 65 : 0x61,2);
  await input(app,"query");
  await click(app,"Rename");
  await until(app,s => tagged(s,changed));
  assert.equal(await readFile(join(root,changed),"utf8"),"tagged text");

  await close(app);
  app = await open();
  await until(app,s => tagged(s,changed));
  if (collections) {
    await click(app,"zqtest",isTab);
    await until(app,s => tagged(s,changed) && s.widgets.some(w => isTab(w) && w.label==="zqtest" && w.state.selected));
    await click(app,"workspace",isTab);
  }
  await click(app,"File tags",w => w.x<184);
  await click(app,"zqtest",w => w.x>=330 && w.y>=150);
  await click(app,changed,w => w.x>=330);
  await until(app,s => tagged(s,changed)?.state?.selected);
  if (dragTags) {
    const widgets = await until(app,s => {
      const item = s.widgets.find(w => w.enabled && w.label==="Other folder" && fileRow(w));
      const tag = s.widgets.find(w => w.enabled && w.label==="zqtest" && w.x<184 && w.y>=291);
      return item && tag ? [item,tag] : null;
    });
    const center = w => [w.x+Math.floor(w.w/2),w.y+Math.floor(w.h/2)];
    await input(app,"drag-to",...center(widgets[0]),...center(widgets[1]));
    await until(app,s => s.texts.some(run => run.text.includes("Assigned tag zqtest")));
    await click(app,"zqtest",w => w.x<184 && w.y>=291);
    await until(app,s => tagged(s,"Other folder") && tagged(s,changed));
    await click(app,"Workspace root");
  } else {
    await click(app,"Other folder",fileRow,"right");
    await click(app,"Assign or remove tags…");
    await click(app,"zqtest",w => w.x>=330 && w.y>=150);
    await click(app,"Assign to selection");
    await click(app,"Close file tags");
  }
  await until(app,s => tagged(s,"Other folder"));

  await rename(join(root,changed),join(root,"moved-outside-tigr"));
  await writeFile(join(root,changed),"replacement");
  if (collections) {
    await click(app,"zqtest",isTab);
    await click(app,"↻");
    await until(app,s => s.texts.some(run => run.text.includes("Tagged item unavailable")));
    await click(app,"workspace",isTab);
  }
  await click(app,"File tags",w => w.x<184);
  await click(app,"zqtest",w => w.x>=330 && w.y>=150);
  await click(app,changed,w => w.x>=330);
  await until(app,s => s.texts.some(run => run.text.includes("The tagged item is unavailable.")));
  await click(app,"Remove tag from " + changed);
  await click(app,"Remove tag from Other folder");
  await until(app,s => s.texts.some(run => run.text==="This tag has no items."));
  await click(app,"Delete tag…");
  await click(app,"Delete tag");
  await until(app,s => s.texts.some(run => run.text==="No tags yet."));
  await click(app,"Close file tags");
  await until(app,s => s.widgets.some(w => w.label===changed && fileRow(w) && w.state?.tag_colors===undefined));
  assert.equal(await readFile(join(root,changed),"utf8"),"replacement");
  await close(app);
  await writeFile(join(output,"tags-mcp.json"),JSON.stringify({unicodeItem:true,folder:true,color:"Blue",rename:true,persisted:true,reveal:true,staleRejected:true,removed:true,collections,dragTags},null,2));
  console.log("PASS native tag creation, color, rename, persistence, reveal and stale identity checks." + (collections ? " Verified collection tabs, Grid, Columns, split panes, history and reload." : "") + (dragTags ? " Verified drag-to-tag assignment without moving files." : ""));
} finally {
  for (const app of apps) {
    if (app.bridge) app.bridge.stdin.end();
    if (app.child.exitCode===null) app.child.kill();
  }
}
