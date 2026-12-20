
import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {spawn,execFile} from "node:child_process";
import {mkdtemp,mkdir,readFile,unlink,writeFile} from "node:fs/promises";
import {join,resolve} from "node:path";
import {setTimeout as pause} from "node:timers/promises";
import {promisify} from "node:util";
import {fileURLToPath} from "node:url";
const exec=promisify(execFile);
const args=process.argv.slice(2);
assert.equal(args.length,4,"Pass the packaged binary, native input helper, MCP adapter and evidence directory");
const [binary,helper,bridge,output]=args.map(x=>resolve(x));
const windows=process.platform==="win32";
const qa=await mkdtemp(join(output,"mcp-shell-menu-"));
const root=join(qa,"workspace"), state=join(qa,"state");
const suffix=randomBytes(7).toString("hex");
const extension=".tgqa"+suffix;
const name="Tài liệu thử"+extension;
const other="Other file.txt";
const path=join(root,name);
const marker=join(qa,"target.txt");
const createdFile="Shell created.txt";
const markerHandler=join(qa,"record-target.mjs");
const menuLabel="Tigr QA command";
await mkdir(root);
await writeFile(path,"Native Shell menu test");
await writeFile(join(root,other),"This type has no test command.");
await writeFile(markerHandler,
  'import {writeFileSync} from "node:fs";\n' +
  'writeFileSync(' + JSON.stringify(marker) + ',process.argv[2]);\n' +
  'writeFileSync(' + JSON.stringify(join(root,createdFile)) + ',"Created by a registered test verb");\n');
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

const options = {windowsHide:true, timeout:15000};
const registry = (...args) => exec("reg.exe",args,options);
const keys = [];
async function registerVerb() {
  const classes = "HKCU\\Software\\Classes\\";
  const id = "TigrFiles.Test.Menu." + suffix;
  const extensionKey = classes + extension;
  const programKey = classes + id;
  await assert.rejects(registry("query",extensionKey));
  await assert.rejects(registry("query",programKey));
  await registry("add",extensionKey,"/ve","/d",id,"/f");
  keys.push(extensionKey);
  const verbKey = programKey + "\\shell\\tigr-qa-record";
  await registry("add",verbKey,"/ve","/d",menuLabel,"/f");
  keys.push(programKey);
  await registry("add",verbKey + "\\command","/ve","/d",
    '"' + process.execPath + '" "' + markerHandler + '" "%1"','/f');
}

async function manipulateNativeMenu(action) {
  const script = fileURLToPath(new URL("./windows-shell-menu.ps1",import.meta.url));
  await exec("powershell.exe",["-NoProfile","-STA","-ExecutionPolicy","Bypass","-File",script,action,menuLabel],options);
}

const shellMenu = "Windows Shell menu…";
const managePins = "Manage Shell pins…";
const unavailable = "The pinned Shell command is unavailable for this item.";
const proof = {};
async function actionsFor(app,item) {
  await hit(app,item,w => w.x > 184);
  await hit(app,"Actions ›");
}

async function findPin(app) {
  for (let page=0; page<20; page++) {
    const widgets = await until(app,w => w.some(x => x.enabled && x.role &&
      (x.label === menuLabel || x.label === "Next page")));
    if (widgets.some(w => w.enabled && w.label === menuLabel)) return;
    if (!widgets.some(w => w.enabled && w.label === "Next page")) break;
    await hit(app,"Next page");
  }
  throw new Error("The registered verb could not be pinned");
}

try {
  if (windows) {
    await registerVerb();
    const catalog = await exec(binary,["--shell-worker",root,name,"context-list",""],options);
    const [state,...entries] = catalog.stdout.trimEnd().split(/\r?\n/);
    assert.equal(state,"context-list",catalog.stdout);
    assert(entries.some(entry => Buffer.from(entry.split("/").at(-1),"hex").toString("utf8") === menuLabel),
      "The registered test entry must expose a canonical verb");
  }
  let app = await open();
  await hit(app,"Workspace root");
  await actionsFor(app,name);
  if (windows) {
    await hit(app,shellMenu);
    await manipulateNativeMenu("dismiss");
    await assert.rejects(readFile(marker),{code:"ENOENT"});
    proof.dismissedWithoutInvoking = true;

    await hit(app,"Actions ›");
    await hit(app,shellMenu);
    await manipulateNativeMenu("invoke");
    await until(app,w => w.some(x => x.enabled && x.label === createdFile));
    assert.equal(await readFile(marker,"utf8"),path);
    proof.installedVerbReceived = path;
    proof.listingRefreshed = createdFile;

    await actionsFor(app,name);
    await hit(app,managePins);
    await findPin(app);
    await hit(app,menuLabel);
    await hit(app,"Close");
    await close(app);
    await unlink(marker);
    await unlink(join(root,createdFile));

    app = await open();
    await actionsFor(app,name);
    await hit(app,menuLabel);
    await until(app,w => w.some(x => x.enabled && x.label === createdFile));
    assert.equal(await readFile(marker,"utf8"),path);
    proof.pinSurvivedRestartAndInvoked = true;
    await unlink(marker);

    await actionsFor(app,other);
    await hit(app,menuLabel);
    await until(app,w => w.some(x => x.painted && x.label.includes(unavailable)));
    await assert.rejects(readFile(marker),{code:"ENOENT"});
    proof.unavailablePinDidNotInvoke = true;

    await actionsFor(app,other);
    await hit(app,managePins);
    await findPin(app);
    await hit(app,menuLabel);
    await hit(app,"Close");
    await close(app);
    app = await open();
    await actionsFor(app,name);
    const reopenedMenu = await until(app,w => w.some(x => x.enabled && x.label === managePins));
    assert(!reopenedMenu.some(x => x.enabled && x.label === menuLabel));
    proof.unpinSurvivedRestart = true;
  } else {
    const menu = await until(app,w => w.some(x => x.enabled && x.label === "Open with…"));
    assert(!menu.some(w => w.label === shellMenu));
    assert(!menu.some(w => w.label === managePins));
    proof.windowsMenuHidden = true;
    proof.registeredApplicationChooserAvailable = true;
    await perform(app,"escape");
  }
  await close(app);
  await writeFile(join(output,"shell-menu-mcp.json"),JSON.stringify(proof,null,2));
  console.log("PASS native Windows Shell menu integration or Debian application chooser availability.");
} finally {
  for (const app of apps) if (app.child.exitCode === null) app.child.kill();
  for (const key of keys.reverse()) await registry("delete",key,"/f");
}



