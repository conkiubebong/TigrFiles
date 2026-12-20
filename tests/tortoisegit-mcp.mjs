import assert from "node:assert/strict";
import {execFile, spawn} from "node:child_process";
import {mkdir, mkdtemp, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {setTimeout as pause} from "node:timers/promises";
import {promisify} from "node:util";

const exec = promisify(execFile);
const [binary, helper, output] = process.argv.slice(2).map(path => resolve(path));
const gitUi = process.env.TIGR_TEST_TORTOISEGIT_PROC;
assert(process.platform === "win32" && binary && helper && output && gitUi,
  "Pass the Windows binary, native input helper and output directory. Set TIGR_TEST_TORTOISEGIT_PROC.");
const qa = await mkdtemp(join(output, "tortoisegit-mcp-"));
const workspace = join(qa, "workspace");
const folder = "Kho Git thử";
const repository = join(workspace, folder);
const state = join(qa, "state");
const logLabel = "Show log";
const fixtures = [];
let logPid;

await mkdir(repository, {recursive:true});
await writeFile(join(repository,"Tài liệu.txt"), "Local TortoiseGit fixture");
await exec("git.exe",["-C",repository,"init","-q"]);
await exec("git.exe",["-C",repository,"add","--","Tài liệu.txt"]);
await exec("git.exe",["-C",repository,"-c","user.name=Tigr QA","-c","user.email=qa@example.invalid",
  "commit","-qm","Tigr local fixture history"]);

const shellScript = fileURLToPath(new URL("./windows-shell-menu.ps1",import.meta.url));
const ps = (script,args,env) => exec("powershell.exe",["-NoProfile","-STA","-ExecutionPolicy","Bypass",
  "-File",script,...args.map(String)],{windowsHide:true,timeout:20000,env});
const runPs = (command, env = process.env) => exec("powershell.exe",["-NoProfile","-STA","-Command",command],
  {windowsHide:true,timeout:10000,env});

async function until(probe, description, count=45) {
  for (let i=0;i<count;i++){
    const result=await probe();
    if(result)return result;
    await pause(125);
  }
  throw Error("Expected "+description);
}
async function open() {
  const child=spawn(binary,[workspace,"--inspect","0"],{windowsHide:true,stdio:["ignore","pipe","inherit"],
    env:{...process.env,TIGR_FILES_LANGUAGE:"en",LOCALAPPDATA:state}});
  fixtures.push(child);
  let log="";
  child.stdout.on("data",data=>log+=data);
  const [,port,token]=await until(()=>log.match(/Inspector port (\d+) token ([a-f0-9]+)/),"native inspector",100);
  return {child,port,token};
}
async function inspect(app) {
  const response=await fetch("http://127.0.0.1:"+app.port+"/snapshot",
    {headers:{Authorization:"Bearer "+app.token},signal:AbortSignal.timeout(2000)});
  assert(response.ok);
  return response.json();
}
async function hit(app,label,extra=()=>true) {
  const widget=await until(async()=>(await inspect(app)).widgets.find(w=>w.enabled&&w.label===label&&extra(w)),label);
  await ps(helper,[app.child.pid,"click",widget.x+Math.floor(widget.w/2),widget.y+Math.floor(widget.h/2)]);
}
async function actionsFor(app) {
  await hit(app,folder,w=>w.x>184&&w.y>=195);
  await hit(app,"Actions ›");
}
async function close(app) {
  await ps(helper,[app.child.pid,"close",0,0]);
  await until(()=>app.child.exitCode===0,"clean exit of Tigr Files");
}
async function findPin(app) {
  for(let i=0;i<20;i++){
    const rows=await until(async()=>{
      const {widgets}=await inspect(app);
      return widgets.some(w=>w.enabled&&(w.label===logLabel||w.label==="Next page")) ? widgets : null;
    },"Shell pin catalog");
    if(rows.some(w=>w.enabled&&w.label===logLabel))return;
    await hit(app,"Next page");
  }
  throw Error("The TortoiseGit Show log command is absent from the pin catalog");
}

try{
  let app=await open();
  await hit(app,"Workspace root");
  await actionsFor(app);
  await hit(app,"Windows Shell menu…");
  const worker=await until(async()=>{
    const {stdout}=await runPs("Get-CimInstance Win32_Process -Filter ('ParentProcessId=' + $env:TIGR_QA_PARENT) | "+
      "Where-Object { $_.CommandLine -match ' --shell-worker .*\\scontext\\s' } | Select-Object -First 1 -ExpandProperty ProcessId",
      {...process.env,TIGR_QA_PARENT:String(app.child.pid)});
    return Number(stdout.trim())||null;
  },"Windows Shell menu worker");
  await ps(shellScript,["dismiss",logLabel,worker,"TortoiseGit"]);

  await actionsFor(app);
  await hit(app,"Manage Shell pins…");
  await findPin(app);
  await hit(app,logLabel);
  await hit(app,"Close");
  await close(app);

  app=await open();
  await actionsFor(app);
  await hit(app,logLabel);
  const launched=await until(async()=>{
    const {stdout}=await runPs("$process=Get-CimInstance Win32_Process -Filter \"Name='TortoiseGitProc.exe'\" | "+
      "Where-Object { $_.ExecutablePath -eq $env:TIGR_QA_TORTOISEGIT -and $_.CommandLine.Contains($env:TIGR_QA_REPO) -and "+
      "$_.CommandLine -match '/command:log' } | Select-Object -First 1; "+
      "if($process){$native=Get-Process -Id $process.ProcessId -ErrorAction SilentlyContinue; "+
      "if($native.MainWindowTitle -match 'Log'){ @{pid=$process.ProcessId;title=$native.MainWindowTitle} | ConvertTo-Json -Compress }}",
      {...process.env,TIGR_QA_TORTOISEGIT:resolve(gitUi),TIGR_QA_REPO:repository});
    return stdout.trim() ? JSON.parse(stdout) : null;
  },"TortoiseGit history window for the selected repository");
  logPid=launched.pid;
  const proof={nestedMenu:"TortoiseGit / Show log",pinnedAcrossRestart:true,selectedRepository:folder,
    dialog:launched.title};
  await writeFile(join(qa,"proof.json"),JSON.stringify(proof,null,2));
  console.log(JSON.stringify(proof));
  await close(app);
}finally{
  if(logPid){
    await runPs("$p=Get-Process -Id $env:TIGR_QA_LOG_PID -ErrorAction SilentlyContinue; "+
      "if($p -and $p.Path -eq $env:TIGR_QA_TORTOISEGIT){$null=$p.CloseMainWindow()}",
      {...process.env,TIGR_QA_LOG_PID:String(logPid),TIGR_QA_TORTOISEGIT:resolve(gitUi)});
  }
  for(const child of fixtures)if(child.exitCode===null)child.kill();
}
