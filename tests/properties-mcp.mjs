
import assert from "node:assert/strict";
import {spawn,execFile} from "node:child_process";
import {chmod,mkdtemp,mkdir,rmdir,stat,utimes,writeFile} from "node:fs/promises";
import {join,resolve} from "node:path";
import {setTimeout as pause} from "node:timers/promises";
import {promisify} from "node:util";
import {fileURLToPath} from "node:url";
const exec=promisify(execFile);
const args=process.argv.slice(2);
assert.equal(args.length,4,"Pass the packaged binary, native input helper, MCP adapter and evidence directory");
const [binary,helper,bridge,output]=args.map(x=>resolve(x));
const windows=process.platform==="win32";
const qa=await mkdtemp(join(output,"mcp-properties-"));
const root=join(qa,"workspace thử nghiệm đường dẫn dài với khoảng trắng và tên Unicode để xuống dòng"), state=join(qa,"state");
const name = "Tài liệu thử.txt";
const folder = "Thư mục mẫu";
const path = join(root,name);
await mkdir(join(root,folder),{recursive:true});
await writeFile(path,Buffer.alloc(98304,65));
const accessed = 1716554380;
const modified = 1716467920;
await utimes(path,accessed,modified);
if (windows) await exec("attrib.exe",["+R",path]);
else await chmod(path,0o640);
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
  const args=[String(windows?app.pid:app.xid),action,String(x),String(y),...to.map(String)];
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



function localTime(seconds) {
  const d = new Date(seconds * 1000);
  const pad = n => String(n).padStart(2,"0");
  return pad(d.getDate()) + "/" + pad(d.getMonth()+1) + "/" + d.getFullYear()
    + "  " + [d.getHours(),d.getMinutes(),d.getSeconds()].map(pad).join(":");
}
const text = (widgets,title,value) => widgets.some(w => w.painted && w.label.startsWith(title+"  ·  ")
  && (value === undefined || w.label.endsWith(value)));
async function openProperties(app,name,type) {
  await hit(app,name,w => w.x >= 184 && w.y >= 195);
  await hit(app,"Actions ›");
  await hit(app,"Properties…");
  return until(app,w => text(w,"Name",name) && text(w,"Type",type) &&
    w.some(x => x.enabled && x.label === "Copy path"));
}

async function verifyCopiedPath(app, widgets, expected) {
  const caption = widgets.find(w => w.painted && w.label === "Path");
  const kind = widgets.find(w => w.painted && w.label.startsWith("Type  ·  "));
  assert(caption && kind, "Long path should have a separate caption above the wrapped text");
  const lines = widgets.filter(w => w.painted && w.x === caption.x && w.y > caption.y &&
    w.y < kind.y).map(w => w.label);
  assert(lines.length > 1);
  assert.equal(lines.join(" "),expected);
  await hit(app,"Copy path");
  await until(app,w => w.some(x => x.painted && x.label === "Path copied."));
  const reply = windows
    ? await exec("powershell.exe",["-NoProfile","-STA","-Command",
      "[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); [Console]::Write((Get-Clipboard -Raw))"],
      {windowsHide:true,timeout:10000})
    : await exec("xclip",["-selection","clipboard","-out","-target","UTF8_STRING"],{timeout:5000});
  assert.equal(reply.stdout,expected);
  return {lines,clipboard:reply.stdout};
}

async function verifySystemProperties(app, widgets, item) {
  const label = "Windows Properties…";
  if (!windows) {
    assert(!widgets.some(w => w.label === label));
    return false;
  }
  await hit(app,label);
  await exec("powershell.exe",["-NoProfile","-ExecutionPolicy","Bypass","-File",
    fileURLToPath(new URL("./windows-property-sheet.ps1",import.meta.url)),String(app.pid),item],
    {windowsHide:true,timeout:15000});
  assert((await rpc(app)).some(w => w.enabled && w.label === "Close"));
  return true;
}

const proof = {};
try {
  const app = await open();
  await hit(app,"Workspace root");
  await hit(app,"Preview",w => w.y < 110);
  const file = await openProperties(app,name,"TXT");
  assert(text(file,"Size","98304 B"));
  assert(text(file,"Allocated size"));
  assert(text(file,"Date modified",localTime(modified)));
  assert(text(file,"Last accessed",localTime(accessed)));
  assert(text(file,"Metadata last changed"));
  const item = await stat(path);
  if (item.birthtimeMs > 0) assert(text(file,"Date created",localTime(Math.floor(item.birthtimeMs/1000))));
  assert(text(file,"Hard links","1"));
  if (windows) assert(text(file,"Read-only attribute","Yes"));
  else {
    assert(text(file,"Unix permissions","640"));
    assert(text(file,"Owner (UID / GID)",item.uid + " / " + item.gid));
  }
  proof.file = file.filter(w=>w.painted && w.label.includes("  ·  ")).map(w=>w.label);
  proof.filePath = await verifyCopiedPath(app,file,path);
  proof.fileWindowsSheet = await verifySystemProperties(app,file,"Tài liệu thử");
  await hit(app,"Close");
  const directory = await openProperties(app,folder,"Folder");
  assert(text(directory,"Type","Folder"));
  assert(text(directory,"Metadata last changed"));
  assert(!text(directory,"Size") && !text(directory,"Allocated size") && !text(directory,"Hard links"));
  proof.folder = directory.filter(w=>w.painted && w.label.includes("  ·  ")).map(w=>w.label);
  proof.folderPath = await verifyCopiedPath(app,directory,join(root,folder));
  proof.folderWindowsSheet = await verifySystemProperties(app,directory,folder);
  if (windows) {
    await rmdir(join(root,folder));
    await hit(app,"Windows Properties…");
    await until(app,w => w.some(x => x.painted && x.label === "Windows could not open the system property sheet."));
    proof.removedFolderRejected = true;
  }
  await hit(app,"Close");
  await close(app);
  await writeFile(join(output,"properties-mcp.json"),JSON.stringify(proof,null,2));
  console.log("PASS MCP file and folder properties, native metadata, wrapped Unicode paths and exact OS clipboard text.");
} finally {
  for (const app of apps) if (app.child.exitCode === null) app.child.kill();
  if (windows) await exec("attrib.exe",["-R",path]);
}
