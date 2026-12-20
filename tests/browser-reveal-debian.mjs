import assert from "node:assert/strict";
import {execFile, spawn} from "node:child_process";
import {createServer} from "node:http";
import {copyFile, chmod, mkdir, mkdtemp, readFile, readdir, writeFile} from "node:fs/promises";
import {dirname, join, resolve} from "node:path";
import {fileURLToPath, pathToFileURL} from "node:url";
import {setTimeout as pause} from "node:timers/promises";
import {promisify} from "node:util";

const exec = promisify(execFile);
const ownPath = fileURLToPath(import.meta.url);
const binary = process.env.TIGR_NATIVE_BIN;
const chromium = process.env.TIGR_TEST_CHROMIUM;
const portalServices = process.env.TIGR_TEST_PORTAL_SERVICES;
const inheritedRoot = process.env.TIGR_TEST_BROWSER_ROOT;
assert(process.platform==="linux" && binary && chromium && typeof WebSocket==="function",
  "Set TIGR_NATIVE_BIN and TIGR_TEST_CHROMIUM and use Node with WebSocket support");

if (!inheritedRoot) {
  const root = await mkdtemp(resolve(process.env.TIGR_TEST_VOLUME ?? "out","browser-reveal-"));
  const env = {...process.env, HOME:root, XDG_STATE_HOME:join(root,"state"), XDG_CONFIG_HOME:join(root,"config"),
    XDG_DATA_HOME:join(root,"data"), XDG_DATA_DIRS:join(root,"system"), TIGR_TEST_BROWSER_ROOT:root,
    XDG_RUNTIME_DIR:join(root,"runtime"), TIGR_NATIVE_BIN:resolve(binary), TIGR_TEST_CHROMIUM:resolve(chromium), TIGR_FILES_LANGUAGE:"en"};
  const serviceDir=join(env.XDG_DATA_HOME,"dbus-1","services");
  await mkdir(serviceDir,{recursive:true});
  await mkdir(env.XDG_RUNTIME_DIR,{mode:0o700});
  if(portalServices){
    const config=join(env.XDG_CONFIG_HOME,"xdg-desktop-portal");
    await mkdir(config,{recursive:true});
    await writeFile(join(config,"portals.conf"),"[preferred]\ndefault=gtk\n");
    for(const file of await readdir(portalServices)){
      if(file.endsWith(".service")) await copyFile(join(portalServices,file),join(serviceDir,file));
    }
  }
  try {
    const {stdout} = await exec("xvfb-run",["-a","-s","-screen 0 1280x800x24","dbus-run-session","--",
      process.execPath,...process.execArgv,ownPath],{env,timeout:90000});
    process.stdout.write(stdout);
  } catch (error) {
    process.stdout.write(error.stdout ?? "");
    process.stderr.write(error.stderr ?? "");
    throw Error("Browser reveal failed. Evidence directory: "+root);
  }
} else {
  await verifyBrowser(inheritedRoot);
}

async function until(probe, description) {
  for(let i=0;i<120;i++){
    const result=await probe();
    if(result) return result;
    await pause(100);
  }
  throw Error("Expected "+description);
}

async function connect(url) {
  const socket=new WebSocket(url);
  await new Promise((done,fail)=>{
    socket.addEventListener("open",done,{once:true});
    socket.addEventListener("error",fail,{once:true});
  });
  let id=0;
  return {
    call(method,params={}) {
      const request=++id;
      return new Promise((done,fail)=>{
        const timeout=setTimeout(()=>{
          socket.removeEventListener("message",receive);
          fail(Error("DevTools request timed out: "+method));
        },5000);
        function receive(event) {
          const reply=JSON.parse(event.data);
          if(reply.id!==request) return;
          clearTimeout(timeout);
          socket.removeEventListener("message",receive);
          if(reply.error) fail(Error(reply.error.message));
          else done(reply.result);
        }
        socket.addEventListener("message",receive);
        socket.send(JSON.stringify({id:request,method,params}));
      });
    },
    close(){socket.close();}
  };
}

async function evaluate(page,expression) {
  const result=await page.call("Runtime.evaluate",{expression,returnByValue:true});
  assert(!result.exceptionDetails,JSON.stringify(result.exceptionDetails));
  return result.result.value;
}

async function verifyBrowser(root) {
  const profile=join(root,"chrome"), files=join(root,"Tệp tải xuống"), logs=join(root,"windows"), bundle=join(root,"Tigr Files");
  const names=["Báo cáo #1.txt","Báo cáo #2.txt"];
  await Promise.all([mkdir(join(profile,"Default"),{recursive:true}),mkdir(files),mkdir(logs),mkdir(bundle)]);
  await writeFile(join(profile,"Default","Preferences"),
    JSON.stringify({download:{default_directory:files,prompt_for_download:false,directory_upgrade:true}}));
  for(const file of ["register-launcher.sh","tigr-files-dbus"]){
    await copyFile(join(dirname(binary),file),join(bundle,file));
    await chmod(join(bundle,file),0o755);
  }
  await writeFile(join(bundle,"tigr-files"),"#!/bin/sh\n"+
    'exec "$TIGR_NATIVE_BIN" "$@" --inspect 0 > "$TIGR_TEST_BROWSER_ROOT/windows/$$.log" 2>&1\n',{mode:0o755});
  await exec("sh",[join(bundle,"register-launcher.sh"),"enable-reveal"]);

  const server=createServer((request,response)=>{
    const filename=names[Number(request.url.slice(1))];
    if(!filename){response.writeHead(404).end();return;}
    response.writeHead(200,{"Content-Type":"application/octet-stream",
      "Content-Disposition":"attachment; filename*=UTF-8''"+encodeURIComponent(filename)});
    response.end("Local download fixture for "+filename);
  });
  await new Promise(done=>server.listen(0,"127.0.0.1",done));
  const monitor=spawn("dbus-monitor",["--session",
    "type='method_call',destination='org.freedesktop.FileManager1',interface='org.freedesktop.FileManager1',member='ShowItems'",
    "type='method_call',destination='org.freedesktop.portal.Desktop',interface='org.freedesktop.portal.OpenURI',member='OpenDirectory'"],
    {stdio:["ignore","pipe","inherit"]});
  let traffic="";
  monitor.stdout.on("data",data=>traffic+=data);
  const args=["--user-data-dir="+profile,"--remote-debugging-port=0","--no-first-run",
    "--no-default-browser-check","--disable-background-networking","--disable-gpu","--ozone-platform=x11","about:blank"];
  const browser=spawn(chromium,args,{stdio:["ignore","ignore","pipe"]});
  let diagnostics="";
  browser.stderr.on("data",data=>diagnostics+=data);
  let cdp, manager, source;

  const snapshot=async file=>{
    const auth=(await readFile(join(logs,file),"utf8")).match(/Inspector port (\d+) token ([a-f0-9]+)/);
    if(!auth)return null;
    const res=await fetch("http://127.0.0.1:"+auth[1]+"/snapshot",
      {headers:{Authorization:"Bearer "+auth[2]},signal:AbortSignal.timeout(2000)});
    return res.ok ? res.json() : null;
  };
  const selected=(data,label)=>data?.widgets.some(w=>w.label===label && w.state?.selected);

  try {
    const info=await until(()=>{
      if(browser.exitCode!==null || browser.signalCode) throw Error("Chromium exited: "+diagnostics);
      return readFile(join(profile,"DevToolsActivePort"),"utf8").catch(()=>null);
    },"Chromium DevTools port");
    const [port,path]=info.trim().split(/\r?\n/);
    const host="127.0.0.1:"+port;
    cdp=await connect("ws://"+host+path);
    const target=await cdp.call("Target.createTarget",{url:"chrome://downloads/"});
    const getPage=async targetId=>{
      const page=await until(async()=>(await (await fetch("http://"+host+"/json/list")).json())
        .find(entry=>entry.id===targetId),"Chromium page");
      return connect(page.webSocketDebuggerUrl);
    };
    manager=await getPage(target.targetId);
    source=await getPage((await cdp.call("Target.createTarget",{url:"about:blank"})).targetId);
    assert.deepEqual(await readdir(logs),[],"Tigr Files must start cold");
    const observations=[];
    for(const [index,filename] of names.entries()){
      const prior=await readdir(logs);
      await source.call("Page.navigate",{url:"http://127.0.0.1:"+server.address().port+"/"+index});
      await until(()=>readFile(join(files,filename),"utf8").catch(()=>null),"downloaded fixture");
      await cdp.call("Target.activateTarget",{targetId:target.targetId});
      await manager.call("Page.bringToFront");
      const row='[...(document.querySelector("downloads-manager")?.shadowRoot?.querySelectorAll("downloads-item")??[])]'+
        '.find(row=>row.data?.fileName=== '+JSON.stringify(filename)+')';
      const visible=async ids=>evaluate(manager,'(()=>{const root='+row+'?.shadowRoot; for(const id of '+JSON.stringify(ids)+
        '){const b=root?.getElementById(id);const r=b?.getBoundingClientRect();if(!b?.hidden&&r?.width>0&&r?.height>0)'+
        'return {id,x:r.x+r.width/2,y:r.y+r.height/2};}return null;})()');
      const click=async ({x,y})=>{
        await manager.call("Input.dispatchMouseEvent",{type:"mouseMoved",x,y});
        await manager.call("Input.dispatchMouseEvent",{type:"mousePressed",x,y,button:"left",clickCount:1});
        await manager.call("Input.dispatchMouseEvent",{type:"mouseReleased",x,y,button:"left",clickCount:1});
      };
      let action=await until(()=>visible(["quick-show-in-folder","more-actions"]),"download reveal controls");
      if(action.id==="more-actions"){
        await click(action);
        action=await until(()=>visible(["show-in-folder","quick-show-in-folder"]),"Show in folder action");
      }
      await click(action);
      const uri=pathToFileURL(join(files,filename)).href;
      await until(()=>traffic.split(/\r?\n/).some(line=>line.includes(uri)),
        "Chromium FileManager1 request for "+filename);
      const window=await until(async()=>{
        for(const log of await readdir(logs)) {
          if(!prior.includes(log) && selected(await snapshot(log),filename)) return log;
        }
        return null;
      },"native file selection for "+filename);
      if(index===1) assert(selected(await snapshot(observations[0].window),names[0]),"First window retained its selection");
      observations.push({filename,action:action.id,window,priorWindows:prior.length});
    }
    const portalCalls=(traffic.match(/member=OpenDirectory/g)??[]).length;
    assert.equal(portalCalls,portalServices ? names.length : 0,"Expected Chromium's configured reveal route");
    const proof={chromium:(await cdp.call("Browser.getVersion")).product,destination:"org.freedesktop.FileManager1",
      display:"X11 (Xvfb)",portalCalls,observations};
    await writeFile(join(root,"proof.json"),JSON.stringify(proof,null,2));
    console.log(JSON.stringify(proof));
  } finally {
    source?.close();
    manager?.close();
    if(cdp){
      try{await cdp.call("Browser.close");}catch{}
      cdp.close();
    }
    if(browser.exitCode===null && !browser.signalCode) browser.kill();
    if(monitor.exitCode===null) monitor.kill();
    for(const file of await readdir(logs)){
      const pid=Number(file.match(/^(\d+)\.log$/)?.[1]);
      if(Number.isSafeInteger(pid)){
        try{process.kill(pid);}catch(error){if(error.code!=="ESRCH")throw error;}
      }
    }
    server.closeAllConnections();
    server.close();
    await writeFile(join(root,"dbus.log"),traffic);
    await writeFile(join(root,"chromium.log"),diagnostics);
  }
}
