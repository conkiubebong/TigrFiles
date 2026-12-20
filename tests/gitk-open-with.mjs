import assert from "node:assert/strict";
import {execFile,spawn} from "node:child_process";
import {mkdir,mkdtemp,readFile,writeFile} from "node:fs/promises";
import {join,resolve} from "node:path";
import {setTimeout as pause} from "node:timers/promises";
import {promisify} from "node:util";

const exec=promisify(execFile);
const [binary,helper,gitk,wish,output] = process.argv.slice(2).map(resolvePath=>resolve(resolvePath));
const qa=await mkdtemp(join(output,"gitk-mcp-"));
const root=join(qa,"Kho Git thử");
const file="Tài liệu.txt";
const item=join(root,file);
const data=join(qa,"data"), apps=join(data,"applications");
const label="Gitk - File history";
const marker=join(qa,"launched.txt"), script=join(qa,"launch-gitk.sh");
const probe=join(qa,"verify-gitk.tcl"), windowMarker=join(qa,"gitk-window.txt"), viewerLog=join(qa,"gitk.log");
const history="Tigr Files Git history fixture";
const env={...process.env,TIGR_FILES_LANGUAGE:"en",XDG_DATA_DIRS:data,XDG_DATA_HOME:data,XDG_STATE_HOME:join(qa,"state"),
  XDG_CONFIG_HOME:join(qa,"config"),TIGR_QA_WISH:wish,TIGR_QA_GITK:gitk,TIGR_QA_MARKER:marker,
  TIGR_QA_PROBE:probe,TIGR_QA_WINDOW_MARKER:windowMarker,TIGR_QA_VIEWER_LOG:viewerLog,TIGR_QA_HISTORY:history};

await mkdir(root);
await mkdir(apps,{recursive:true});
await writeFile(item,"Local Git history.");
await exec("git",["-C",root,"init","-q"]);
await exec("git",["-C",root,"add","--",file]);
await exec("git",["-C",root,"-c","user.name=Tigr QA","-c","user.email=qa@example.invalid","commit","-qm",history]);
await writeFile(script,'#!/bin/sh\nprintf "%s\\n" "$$" "$PWD" "$1" > "$TIGR_QA_MARKER"\n'+
  'exec "$TIGR_QA_WISH" "$TIGR_QA_PROBE" -- "$1" > "$TIGR_QA_VIEWER_LOG" 2>&1\n',{mode:0o755});
await writeFile(probe,[
  'set modules [file join $::tcl_library tcl8]',
  'if {[file isdirectory $modules]} { ::tcl::tm::path add $modules }',
  'proc observe_history {} {',
  '  if {[string first $::env(TIGR_QA_HISTORY) [array get ::commitinfo]] < 0} { after 100 observe_history; return }',
  '  set proof [open $::env(TIGR_QA_WINDOW_MARKER) w]',
  '  puts $proof [wm title .]',
  '  close $proof',
  '}',
  'set argv0 $::env(TIGR_QA_GITK)',
  'after 100 observe_history',
  'source $argv0',
  ''
].join('\n'));
await writeFile(join(apps,"org.daomai.TigrGitkQA.desktop"),[
  "[Desktop Entry]","Type=Application","Name="+label,'Exec="'+script+'" %f',"Path="+root,
  "Terminal=false","MimeType=text/plain;",""
].join("\n"));
await exec("update-desktop-database",[apps],{env});

async function until(probe,label) {
  for(let i=0;i<80;i++){
    const value=await probe();
    if(value)return value;
    await pause(100);
  }
  throw Error("Expected "+label);
}
const app=spawn(binary,[root,"--inspect","0"],{env,stdio:["ignore","pipe","inherit"]});
let native="";
app.stdout.on("data",chunk=>native+=chunk);
let gitPid;
try {
  const [,port,token]=await until(()=>native.match(/Inspector port (\d+) token ([a-f0-9]+)/),"native window inspector");
  const xid=(await exec(helper,["0","id","0","0"])).stdout.trim();
  async function hit(label,extra=()=>true){
    const widget=await until(async()=>{
      const res=await fetch("http://127.0.0.1:"+port+"/snapshot",{headers:{Authorization:"Bearer "+token}});
      return (await res.json()).widgets.find(w=>w.enabled&&w.label===label&&extra(w));
    },label);
    await exec(helper,[xid,"click",String(widget.x+Math.floor(widget.w/2)),String(widget.y+Math.floor(widget.h/2))]);
  }
  await hit("Workspace root");
  await hit(file,w=>w.x>184&&w.y>=195);
  await hit("Actions ›");
  await hit("Open with…");
  await hit(label);
  const record=await until(()=>readFile(marker,"utf8").catch(()=>null),"GIO invocation");
  const [pid,working,received]=record.trimEnd().split("\n");
  gitPid=Number(pid);
  assert.equal(working,root);
  assert.equal(received,item);
  const title=await until(async()=>(await readFile(windowMarker,"utf8").catch(()=>"")).trim(),
    "Gitk window showing the fixture commit");
  const proof={chooser:label,file,repository:"Kho Git thử",windowTitle:title,commit:history};
  await writeFile(join(qa,"proof.json"),JSON.stringify(proof,null,2));
  console.log(JSON.stringify(proof));
}catch(error){
  console.error(await readFile(viewerLog,"utf8").catch(()=>"Gitk was not started"));
  throw error;
}finally{
  if(app.exitCode===null)app.kill();
  if(Number.isSafeInteger(gitPid)){
    try{process.kill(gitPid);}catch(error){if(error.code!=="ESRCH")throw error;}
  }
}
