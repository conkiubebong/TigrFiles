import assert from "node:assert/strict";
import {spawn, execFile} from "node:child_process";
import {mkdtemp, mkdir, readFile, readdir, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {setTimeout as pause} from "node:timers/promises";
import {promisify} from "node:util";

const exec = promisify(execFile);
const args = process.argv.slice(2);
assert.equal(args.length, 4, "Pass the packaged binary, native input helper, MCP adapter and evidence directory");
const [inputBinary, inputHelper, inputMcp, inputOutput] = args;
const binary = resolve(inputBinary);
const helper = resolve(inputHelper);
const bridge = resolve(inputMcp);
const output = resolve(inputOutput);
const qa = await mkdtemp(join(output, "mcp-transfer-conflicts-"));
const root = join(qa,"workspace");
await mkdir(root);
const state = join(qa, "state");
const data = join(qa,"data");
await mkdir(data);
const windows = process.platform === "win32";
const testGroup = process.env.TIGR_TEST_GROUP_SELECTION === "1";
const textHelper = process.env.TIGR_TEST_TEXT_HELPER;
const children = [];

async function open() {
  const child = spawn(binary, [root, "--inspect", "0"], {
    windowsHide:true, stdio:["ignore", "pipe", "inherit"],
    env:{...process.env, LOCALAPPDATA:state, XDG_STATE_HOME:state, XDG_DATA_HOME:data, TIGR_FILES_LANGUAGE:"en"}
  });
  children.push(child);
  let log = "";
  child.stdout.on("data", chunk => {log += chunk;});
  for (let t = 0; t < 80; t++) {
    const auth = log.match(/Inspector port (\d+) token ([a-f0-9]+)/);
    if (auth) {
      const app = {child, port:auth[1], token:auth[2]};
      if (testGroup && !windows) app.xid = (await exec(helper,["0","id","0","0"],{timeout:5000})).stdout.trim();
      return app;
    }
    await pause(60);
  }
  throw Error("No inspector");
}

async function rpc(app, tool = "ui.inspect_tree") {
  const peer = spawn(bridge.endsWith('.mjs') ? process.execPath : bridge, bridge.endsWith('.mjs') ? [bridge, app.port, app.token] : [app.port, app.token], {windowsHide:true, stdio:["pipe","pipe","inherit"]});
  let reply = "";
  peer.stdout.on("data", chunk => {reply += chunk;});
  const done = new Promise(ok => peer.on("close", ok));
  peer.stdin.end(JSON.stringify({jsonrpc:"2.0",id:1,method:"initialize",params:{protocolVersion:"2025-06-18"}}) + "\n" +
    JSON.stringify({jsonrpc:"2.0",id:2,method:"tools/call",params:{name:tool,arguments:{}}}) + "\n");
  assert.equal(await done, 0);
  const response = JSON.parse(reply.trim().split(/\r?\n/).at(-1));
  assert(!response.result.isError, JSON.stringify(response.result));
  return JSON.parse(response.result.content[0].text);
}

async function until(app, match) {
  let tree;
  for (let trial = 0; trial < 25; trial++) {
    tree = await rpc(app);
    if (await match(tree.widgets)) return tree;
    await pause(150);
  }
  throw Error("Expected widget state did not appear: " + JSON.stringify(tree.widgets
    .filter(w => w.enabled)
    .map(w => [w.label,w.x,w.y,w.state,w.focused])));
}
async function perform(app, action, x = 0, y = 0) {
  const args = [String(app.xid ?? app.child.pid), action, String(x), String(y)];
  if (windows) {
    await exec("powershell.exe", ["-NoProfile","-ExecutionPolicy","Bypass","-File",helper,...args], {windowsHide:true,timeout:10000});
  } else {
    await exec(helper, args, {timeout:10000});
  }
}
async function click(app, title, extra = () => true, action = "click") {
  const matches = x => x.label === title && x.enabled && extra(x);
  const tree = await until(app, w => w.some(matches));
  const widget = tree.widgets.find(matches);
  await perform(app, action, widget.x + Math.floor(widget.w / 2), widget.y + Math.floor(widget.h / 2));
}
async function close(app) {
  await perform(app, "close");
  for (let i=0; i<30 && app.child.exitCode === null; ++i) await pause(100);
  assert.equal(app.child.exitCode,0,"Graceful window close should save the session");
}

const ruleLabel = "Apply to remaining name conflicts in this batch";
const copyNames = ["Copy a.txt", "Copy b.txt", "Copy tài liệu.txt"];
const moveNames = ["Move a.txt", "Move b.txt", "Move tài liệu.txt"];
const single = "Single.txt";
const copyTarget = "copy-target";
const moveTarget = "move-target";
for (const destination of [copyTarget, moveTarget]) await mkdir(join(root, destination));
for (const name of [...copyNames, ...moveNames, single]) await writeFile(join(root, name), "source " + name);
for (const [target, names] of [[copyTarget, copyNames], [moveTarget, moveNames]]) {
  for (const name of [names[0], names[2]]) await writeFile(join(root, target, name), "existing " + name);
}
await writeFile(join(root, copyTarget, "Copy a (2).txt"), "existing numbered name");
await writeFile(join(root, moveTarget, single), "existing single");

const enabled = label => widgets => widgets.some(w => w.label === label && w.enabled);
const content = (destination, file) => readFile(join(root, destination, file), "utf8");
const proof = {};

async function select(app, names) {
  await click(app, names[0], w => w.x > 180 && w.y > 195 && typeof w.state?.selected === "boolean");
  for (const name of names.slice(1)) await click(app, "Select item " + name);
  await until(app, widgets => names.every(name => widgets.some(w => w.label === name && w.state?.selected === true)));
}

async function begin(app, names, command, target) {
  await select(app,names);
  await click(app, "Actions ›");
  await click(app, command + " to…");
  await click(app, "›  " + target);
  await click(app, command);
  await until(app, enabled("Keep both"));
}

async function verifyGroup(app) {
  assert(textHelper,"Provide the native helper for typing a folder name");
  const names = ["Group tree", "Group tài liệu.txt"];
  const folder = "group-target", kept = "group-target (2)";
  await mkdir(join(root,names[0]));
  await mkdir(join(root,folder));
  await writeFile(join(root,names[0],"nested.txt"),"tree payload");
  await writeFile(join(root,names[1]),"file payload");
  await writeFile(join(root,folder,"existing.txt"),"unrelated content");

  async function startGroup(name) {
    await select(app,names);
    await click(app,names[0],w => w.x > 180 && w.y > 195,"right");
    await click(app,"New folder with selection…");
    await click(app,"New name",w => typeof w.state?.value === "string");
    const args = [String(app.child.pid),"type","0","0",windows ? Buffer.from(name).toString("base64") : name];
    await (windows ? exec("powershell.exe",["-NoProfile","-ExecutionPolicy","Bypass","-File",textHelper,...args],{timeout:12000}) :
      exec(textHelper,args,{timeout:10000}));
    await until(app,w => w.some(x => x.enabled && x.label === "New name" && x.state?.value === name));
  }

  await startGroup("cancelled-group");
  await click(app,"Cancel");
  await until(app,w => names.every(name => w.some(x => x.label === name && x.state?.selected === true)));
  assert(!(await readdir(root)).includes("cancelled-group"));
  assert.equal(await content(".",names[1]),"file payload");
  assert.equal(await content(names[0],"nested.txt"),"tree payload");
  proof.cancelLeavesSelectionAndDiskIntact = true;

  await startGroup(folder);
  await click(app,"Create and move");
  await click(app,"Skip");
  await settle(app);
  assert.equal(await content(".",names[1]),"file payload");
  assert.equal(await content(names[0],"nested.txt"),"tree payload");
  assert.deepEqual(await readdir(join(root,folder)),["existing.txt"]);
  proof.skipLeavesAllSourcesAndExistingFolder = true;

  await startGroup(folder);
  await click(app,"Create and move");
  await click(app,"Keep both");
  await until(app,async () => (await readdir(root)).every(name => !names.includes(name)));
  await settle(app);
  assert.equal(await content(kept,names[1]),"file payload");
  assert.equal(await content(join(kept,names[0]),"nested.txt"),"tree payload");
  assert(!(await readdir(root)).some(name => names.includes(name)));
  assert.deepEqual(await readdir(join(root,folder)),["existing.txt"]);
  assert.equal(await content(folder,"existing.txt"),"unrelated content");
  assert.equal(await content(".",single),"source Single.txt");
  proof.keepBothMovesOnlyTheSelectedFileAndTree = true;

  const sessions = join(state,"tigr-files","workspaces");
  const history = (await readdir(sessions)).find(name => name.endsWith(".history"));
  assert(history,"The group should have durable history");
  const records = await Promise.all((await readdir(join(sessions,history))).filter(name => name.endsWith(".entry"))
    .map(name => readFile(join(sessions,history,name),"utf8").then(value => value.split("\n"))));
  const hasRecord = (verb,path) => records.some(fields => fields[1] === verb && fields[5] === "done" &&
    Buffer.from(fields[3],"hex").toString() === path && fields[6] !== "");
  assert(hasRecord("mkdir",kept));
  for (const name of names) assert(hasRecord("move",kept + "/" + name));
  proof.separateGuardedHistoryRecords = true;
}

async function settle(app) {
  await until(app, widgets => enabled("Actions ›")(widgets) &&
    !enabled("Transfer queue")(widgets) && !enabled("Keep both")(widgets) && !enabled(ruleLabel)(widgets));
}

async function verifyConflicts(app) {
  await begin(app, copyNames, "Copy", copyTarget);
  await click(app, ruleLabel);
  await click(app, "Keep both");
  await settle(app);
  assert.equal(await content(copyTarget, "Copy a (2).txt"), "existing numbered name");
  assert.equal(await content(copyTarget, "Copy a (3).txt"), "source Copy a.txt");
  assert.equal(await content(copyTarget, "Copy tài liệu (2).txt"), "source Copy tài liệu.txt");
  assert.equal(await content(copyTarget, copyNames[1]), "source " + copyNames[1]);
  for (const name of copyNames) assert.equal(await content(".", name), "source " + name);
  for (const name of [copyNames[0], copyNames[2]]) assert.equal(await content(copyTarget, name), "existing " + name);
  proof.copyKeepsBothOnlyOnConflicts = true;

  await begin(app, moveNames, "Move", moveTarget);
  const next = await until(app, enabled(ruleLabel));
  const rule = next.widgets.find(w => w.enabled && w.label === ruleLabel);
  assert.equal(rule.state?.checked, false);
  await click(app, ruleLabel);
  await click(app, "Skip");
  await settle(app);
  for (const name of [moveNames[0], moveNames[2]]) {
    assert.equal(await content(moveTarget, name), "existing " + name);
    assert.equal(await content(".", name), "source " + name);
  }
  assert.equal(await content(moveTarget, moveNames[1]), "source " + moveNames[1]);
  await assert.rejects(content(".", moveNames[1]), {code:"ENOENT"});
  await assert.rejects(content(moveTarget, "Move tài liệu (2).txt"), {code:"ENOENT"});
  proof.policyResetBetweenBatches = true;
  proof.moveSkipsConflictsAndMovesUnoccupied = true;

  await begin(app, [single], "Copy", moveTarget);
  assert(!enabled(ruleLabel)((await rpc(app)).widgets));
  await click(app, "Skip");
  await settle(app);
  assert.equal(await content(moveTarget, single), "existing single");
  assert.equal(await content(".", single), "source " + single);
  proof.singleItemKeepsIndividualChoice = true;
}

try {
  const app = await open();
  await click(app, "Workspace root");
  await click(app, "View");
  await click(app, "Item check boxes");
  if (testGroup) {
    await verifyGroup(app);
  } else {
    await verifyConflicts(app);
  }
  await close(app);
  await writeFile(join(output,testGroup ? "group-selection-mcp.json" : "batch-conflicts-mcp.json"),JSON.stringify(proof,null,2));
  console.log(testGroup ? "PASS new folder from selection with safe name handling and individual history." :
    "PASS batch conflict policy on copy and move, per-batch reset and individual conflict behavior.");
} finally {
  for (const child of children) if (child.exitCode === null) child.kill();
}
