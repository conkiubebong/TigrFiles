
import assert from "node:assert/strict";
import {spawn,execFile} from "node:child_process";
import {mkdtemp,mkdir,readFile,utimes,writeFile} from "node:fs/promises";
import {join,resolve} from "node:path";
import {createInterface} from "node:readline";
import {setTimeout as pause} from "node:timers/promises";
import {promisify} from "node:util";
const exec=promisify(execFile);
const args=process.argv.slice(2);
assert.equal(args.length,4,"Pass the packaged binary, native input helper, MCP adapter and evidence directory");
const [binary,helper,bridge,output]=args.map(x=>resolve(x));
const windows=process.platform==="win32";
const qa=await mkdtemp(join(output,"mcp-scroll-"));
const outside=join(qa,"outside-workspace");
const catalogRoot = process.env.TIGR_LARGE_CATALOG_ROOT;
const root=catalogRoot ? resolve(catalogRoot) : join(qa,"workspace"), state=join(qa,"state");
const rowCount = process.env.TIGR_SCROLL_LARGE_FIXTURE === "1" ? 5201 : 220;
const testPan = process.env.TIGR_TEST_COLUMN_PAN === "1";
const testKeyboard = process.env.TIGR_TEST_KEYBOARD === "1";
const testBranchReveal = process.env.TIGR_TEST_BRANCH_REVEAL === "1";
const testSelectLoaded = process.env.TIGR_TEST_SELECT_LOADED === "1";
const testTypeahead = process.env.TIGR_TEST_TYPEAHEAD === "1";
const testPrecision = process.env.TIGR_TEST_PRECISE_SCROLL === "1";
const testDensity = process.env.TIGR_TEST_DENSITY === "1";
const testVolumes = process.env.TIGR_TEST_VOLUME_USAGE === "1";
const testPaneLocations = process.env.TIGR_TEST_PANE_LOCATIONS === "1";
const testAppearance = process.env.TIGR_TEST_APPEARANCE === "1";
const testColumnMetadata = process.env.TIGR_TEST_COLUMN_METADATA === "1";
const testQuickPreview = process.env.TIGR_TEST_QUICK_PREVIEW === "1";
const testAnimationTrace = process.env.TIGR_TEST_ANIMATION_TRACE === "1";
const wheelEvent = process.env.TIGR_X11_WHEEL_EVENT;
const folders = Array.from({length:7}, (_, index) => "level-" + (index + 1));
const rowName = index => "row-" + String(index).padStart(String(rowCount - 1).length,"0") + ".txt";
if (!catalogRoot) {
  await mkdir(root);
  for (let start = 0; start < rowCount; start += 100) {
    await Promise.all(Array.from({length:Math.min(100,rowCount-start)}, (_, index) =>
      writeFile(join(root,rowName(start+index)),"scroll fixture")));
  }
}
if (testPan) {
  const deep = join(root,...folders);
  await mkdir(deep,{recursive:true});
  await writeFile(join(deep,"deep-leaf.txt"),"horizontal scrolling fixture");
}
const metadataFile = "a-metadata.txt";
const metadataFolder = "a-folder";
if (testQuickPreview) {
  const {singleEntryZip} = await import("./zip-fixture.mjs");
  await writeFile(join(root, "a-quick.txt"), "Quick preview text fixture");
  await writeFile(join(root, "zqtest-preview.txt"), "Search result preview fixture");
  await mkdir(join(root, "a-preview"));
  await writeFile(join(root, "a-preview", "inside.txt"), "Right pane preview fixture");
  await writeFile(join(root, "a-archive.zip"), singleEntryZip("member.txt", "Archive member preview fixture"));
  await writeFile(join(root, "a-image.png"), Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAJAAAABICAIAAACWSeutAAAAxklEQVR4nO3RQQ3AIADAQJgQ3vhXhoRp4EWa3Clo0nnWHnR8rwO4Y1iMYTGGxRgWY1iMYTGGxRgWY1iMYTGGxRgWY1iMYTGGxRgWY1iMYTGGxRgWY1iMYTGGxRgWY1iMYTGGxRgWY1iMYTGGxRgWY1iMYTGGxRgWY1iMYTGGxRgWY1iMYTGGxRgWY1iMYTGGxRgWY1iMYTGGxRgWY1iMYTGGxRgWY1iMYTGGxRgWY1iMYTGGxRgWY1iMYTGGxRgWY1iMYaPlBzs+AcYlHKbPAAAAAElFTkSuQmCC", "base64"));
}
if (testColumnMetadata) {
  const path = join(root, metadataFile);
  const modified = new Date(2022, 1, 17, 12);
  await writeFile(path, Buffer.alloc(17 * 1024));
  await utimes(path, modified, modified);
  await mkdir(join(root, metadataFolder));
  await writeFile(join(root, metadataFolder, "child.txt"), Buffer.alloc(29 * 1024));
}
if (testKeyboard || testSelectLoaded || testBranchReveal || testAnimationTrace) {
  await mkdir(join(root,"A branch"));
  await writeFile(join(root,"A branch","inside.txt"),"keyboard fixture");
  await writeFile(join(root,"A branch","next.txt"),"keyboard fixture");
}
const jumpName = "zqtest-giấy tờ.txt";
if (testTypeahead) {
  await writeFile(join(root, "zqa-earlier.txt"), "same initial, different prefix");
  await writeFile(join(root, jumpName), "selected by prefix");
}
if (testPaneLocations) {
  await mkdir(join(root, "zqtest"));
  await writeFile(join(root, "zqtest", "Pane destination.txt"), "independent path");
  await mkdir(outside);
  await writeFile(join(outside, "Outside window.txt"), "new workspace");
}
const apps=[];
async function x11id() {
  const reply=await exec(helper,["0","id","0","0"],{timeout:5000});
  return reply.stdout.trim();
}
async function open(location = root) {
  const home = testPaneLocations ? {USERPROFILE:outside, HOME:outside} : {};
  const child=spawn(binary,[location,"--inspect","0"],{windowsHide:true,stdio:["ignore","pipe","inherit"],env:{...process.env,...home,TIGR_FILES_LANGUAGE:"en",LOCALAPPDATA:state,XDG_STATE_HOME:state}});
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
  if (!app.peer) {
    app.peer = spawn(process.execPath, [bridge, app.port, app.token], {
      windowsHide:true, stdio:["pipe","pipe","inherit"]
    });
    app.replies = createInterface({input:app.peer.stdout})[Symbol.asyncIterator]();
    app.peer.stdin.write(JSON.stringify({jsonrpc:"2.0",id:1,method:"initialize",params:{protocolVersion:"2025-06-18"}})+"\n");
    assert.equal(JSON.parse((await app.replies.next()).value).id,1);
  }
  app.peer.stdin.write(JSON.stringify({jsonrpc:"2.0",id:2,method:"tools/call",params:{name:"ui.inspect_tree",arguments:{}}})+"\n");
  const response = JSON.parse((await app.replies.next()).value);
  assert(!response.result.isError,JSON.stringify(response.result));
  const snapshot = JSON.parse(response.result.content[0].text);
  return [...snapshot.widgets, ...snapshot.texts.map(run => ({...run,label:run.text,painted:true}))];
}
async function until(app, match, interval = 125) {
  let widgets;
  for(let i=0;i<28;i++) {
    widgets=await rpc(app);
    if(match(widgets)) return widgets;
    await pause(interval);
  }
  throw Error("Expected native state: "+JSON.stringify(widgets.filter(x=>x.enabled).map(x=>[x.label,x.role,x.x,x.y,x.state,x.focused])));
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


const fileList = "Scroll file list";
const gridList = "Scroll file grid";
const thumb = (widgets, label, region = () => true) => widgets.find(w => w.label === label && region(w));
const left = w => w.x < 550;
const right = w => w.x >= 550 && w.x < 950;

async function wheel(app, x, y, travel, control = false) {
  if (windows) await perform(app, control ? "wheel-ctrl" : "wheel", x, y, travel & 0xffff);
  else await perform(app, control ? "zoom" : travel < 0 ? "scroll-down" : "scroll-up", x, y);
}

async function waitOffset(app, label, predicate, region = () => true) {
  const widgets = await until(app, w => {
    const bar = thumb(w,label,region);
    return bar && predicate(bar.state);
  }, 16);
  return thumb(widgets,label,region).state.offset_pixels;
}

async function clickColumnText(app, text, action = "click") {
  const isRow = w => w.painted && w.label === text && w.x >= 196 && w.x < 930 && w.y >= 231;
  const widgets = await until(app, w => w.some(isRow));
  const row = widgets.find(isRow);
  await perform(app,action,Math.max(197,row.x - 11),row.y + 4);
}

async function horizontalWheel(app, direction, shift = false) {
  const amount = direction * 480;
  if (windows) await perform(app,shift ? "wheel-shift" : "wheel-x",300,380,(shift ? -amount : amount) & 0xffff);
  else await perform(app,shift ? "wheel-shift" : direction < 0 ? "pan-left" : "pan-right",300,380);
}

async function verifyColumnPan(app, proof) {
  const pan = "Scroll columns horizontally";
  for (const folder of folders) await clickColumnText(app,folder);
  await until(app,w => w.some(x => x.painted && x.label === "deep-leaf.txt"));
  assert((await rpc(app)).some(w => w.label === "workspace" && w.y === 18 && w.state?.selected),
    "Clicks on newly revealed columns must not open a folder by accident");
  const end = await waitOffset(app,pan,s => s.offset_pixels === s.limit_pixels && s.limit_pixels > 0);
  proof.columnPanLimit = end;
  const [intermediate] = await Promise.all([
    waitOffset(app,pan,s => s.target_pixels < s.offset_pixels && s.offset_pixels < end),
    horizontalWheel(app,-1),
  ]);
  proof.columnPanIntermediate = intermediate;
  const leftward = await waitOffset(app,pan,s => s.offset_pixels < end && s.offset_pixels === s.target_pixels);
  await hit(app,"+");
  await until(app,w => w.filter(x => x.label === "workspace" && x.y === 18).length === 2);
  await hit(app,"workspace",w => w.y === 18 && w.x < 200);
  assert.equal(await waitOffset(app,pan,s => s.offset_pixels === s.target_pixels),leftward);
  proof.columnPanRetainedOnTabSwitch = true;

  await horizontalWheel(app,1);
  await waitOffset(app,pan,s => s.offset_pixels === s.target_pixels && s.offset_pixels === end);
  const bar = thumb(await rpc(app),pan);
  const grip = Math.max(16,Math.floor(bar.w * bar.w / (bar.w + end)));
  await perform(app,"drag-to",bar.x + bar.w - Math.floor(grip / 2),bar.y + 4,bar.x + 2,bar.y + 4);
  await waitOffset(app,pan,s => s.offset_pixels === 0 && s.target_pixels === 0);
  await until(app,w => w.some(x => x.painted && x.label === folders[0] && x.y >= 231));
  proof.columnPanDraggedToStart = true;

  await horizontalWheel(app,1,true);
  await waitOffset(app,pan,s => s.offset_pixels === s.target_pixels && s.offset_pixels > 0);
  assert.equal(thumb(await rpc(app),"Scroll column workspace").state.offset_pixels,0);
  proof.columnPanShiftWheel = true;
  const track = thumb(await rpc(app),pan);
  await perform(app,"click",track.x + 2,track.y + 4);
  await waitOffset(app,pan,s => s.offset_pixels === 0 && s.target_pixels === 0);
  await clickColumnText(app,folders[0],"double");
  await until(app,w => w.some(x => x.y === 18 && x.label === folders[0] && x.state?.selected));
  proof.sameRowDoubleClickStillOpens = true;
}

async function verifyColumnMetadata(app) {
  const file = w => w.painted && w.label === metadataFile && w.x >= 196 && w.x < 500;
  const folder = w => w.painted && w.label === metadataFolder && w.x >= 196 && w.x < 500;
  const field = (widgets, value, row = file) => {
    const name = widgets.find(row);
    return name && widgets.find(w => w.painted && w.label === value &&
      w.x > name.x && w.x < name.x + 290 && Math.abs(w.y - name.y) <= 3);
  };
  const size = "17 KB", date = "17/02/2022";
  await hit(app, "Columns");
  await hit(app, "Preview");
  const wide = await until(app, w => field(w, size) && field(w, date)).catch(async error => {
    const firstRowText = (await rpc(app)).filter(w => w.painted && w.y >= 231 && w.y < 256 && w.x > 184);
    throw new Error(`Miller metadata paint: ${JSON.stringify(firstRowText)}`, {cause:error});
  });
  assert(field(wide, size).x < field(wide, date).x);

  await hit(app, "View", w => w.y < 175);
  await hit(app, "Size column ✓");
  await until(app, w => field(w, date) && !field(w, size));
  await hit(app, "View", w => w.y < 175);
  await hit(app, "Size column");
  await until(app, w => field(w, size));

  await until(app, w => field(w, "29 KB", folder), 300);
  await hit(app, "⌄", w => w.y < 58);
  await hit(app, "Settings");
  await hit(app, "File browsing");
  await hit(app, "Calculate folder sizes");
  await hit(app, "Close settings");
  await until(app, w => w.some(folder) && !field(w, "29 KB", folder));

  await hit(app, "Split view");
  const narrow = await until(app, w => w.some(file) && w.some(x => x.label === "Edit pane path" &&
    x.state?.secondary === true) && !field(w, size) && !field(w, date));
  assert(narrow.some(file), "The filename must stay visible when a narrow column omits metadata");
  return {file: metadataFile, size, date, folderSize: "29 KB", sizeOption: true, narrowName: true};
}

async function verifyQuickPreview(app) {
  const modal = w => w.enabled && w.label === "Close quick preview";
  const space = () => perform(app, "key", 32);
  const escape = () => perform(app, "key", windows ? 27 : 0xff1b);
  const openedText = body => until(app, widgets => widgets.some(modal) &&
    widgets.some(w => w.painted && w.label.includes(body)));
  const focusedRow = (label, region = () => true) => until(app, widgets => widgets.some(w =>
    w.focused && w.label === label && region(w)) && !widgets.some(modal));
  await hit(app, "Preview");
  await hit(app, "a-quick.txt", w => w.x > 184);
  await space();
  await openedText("Quick preview text fixture");
  await space();
  await focusedRow("a-quick.txt");
  assert(!(await rpc(app)).some(w => w.painted && w.label === "PREVIEW"));

  await hit(app, "Filter by name");
  await space();
  await until(app, widgets => !widgets.some(modal) && widgets.some(w =>
    w.label === "Filter by name" && w.focused && w.state?.value === " "));
  await perform(app, "key", windows ? 8 : 0xff08);

  await hit(app, "Split view");
  const rightPane = w => w.x > 650;
  await hit(app, "a-preview", rightPane, "double");
  await hit(app, "inside.txt", rightPane);
  await focusedRow("inside.txt", rightPane);
  await space();
  await openedText("Right pane preview fixture");
  await escape();
  await focusedRow("inside.txt", rightPane);
  await hit(app, "Split view");

  await hit(app, "Columns");
  await clickColumnText(app, "a-image.png");
  await space();
  const image = await until(app, widgets => widgets.some(modal) &&
    widgets.some(w => w.label === "Preview image" && w.state?.image_width === 144 && w.state?.image_height === 72));
  await perform(app, "click", ...center(image.find(modal)));
  await until(app, widgets => !widgets.some(modal));

  await clickColumnText(app, "a-archive.zip");
  await clickColumnText(app, "member.txt");
  await space();
  await openedText("Archive member preview fixture");
  await escape();
  await until(app, widgets => !widgets.some(modal));

  await hit(app, "Home", w => w.x < 165);
  await hit(app, "Search workspace files");
  await perform(app, "query");
  await perform(app, "key", windows ? 13 : 0xff0d);
  await hit(app, "zqtest-preview.txt", w => w.x > 184);
  await focusedRow("zqtest-preview.txt");
  await space();
  await openedText("Search result preview fixture");
  await escape();
  await focusedRow("zqtest-preview.txt");
  return {text: true, closeOnSpace: true, retainsFileFocus: true, filterSpace: true,
    splitPane: true, millerImage: true, zipMember: true, searchResult: true};
}

async function verifyKeyboard(app) {
  const keys = {
    down:[40,0xff54], up:[38,0xff52], left:[37,0xff51], right:[39,0xff53],
    home:[36,0xff50], end:[35,0xff57], pageUp:[33,0xff55], pageDown:[34,0xff56], enter:[13,0xff0d],
  };
  const key = (name, shift = false) => perform(app,"key",keys[name][windows ? 0 : 1],Number(shift));
  const file = w => w.enabled && w.y >= 195 && w.x >= 184 && typeof w.state?.selected === "boolean";
  const selected = (w, names, region = () => true) => names.every(name => w.some(x =>
    file(x) && region(x) && x.label === name && x.state?.selected));
  const pick = (name, region = () => true) => hit(app,name,w => file(w) && region(w));
  const waitSelected = (...names) => until(app,w => selected(w,names));

  await hit(app,"Sort ▾");
  await hit(app,"By type");
  await pick(rowName(0));
  await key("home");
  await waitSelected("A branch");
  await key("right");
  await until(app,w => w.some(x => file(x) && x.label === "inside.txt"));
  await key("right");
  await waitSelected("inside.txt");
  await key("left");
  await waitSelected("A branch");
  await key("left");
  await until(app,w => !w.some(x => file(x) && x.label === "inside.txt"));

  await pick(rowName(0));
  await key("down",true);
  await waitSelected(rowName(0),rowName(1));
  await key("end");
  const end = await waitSelected(rowName(rowCount-1));
  const bottom = thumb(end,fileList).state.offset_pixels;
  assert(bottom > 0);
  await key("pageUp");
  await waitOffset(app,fileList,s => s.offset_pixels < bottom);
  await key("pageDown");
  await waitSelected(rowName(rowCount-1));
  await key("home");
  await waitSelected("A branch");

  await hit(app,"Split view");
  await pick(rowName(0),right);
  await until(app,w => w.some(x => file(x) && right(x) && x.label === rowName(0) && x.state.selected && x.focused));
  await key("down");
  await until(app,w => selected(w,["A branch"],left) && selected(w,[rowName(1)],right));
  await hit(app,"Split view");
  await until(app,w => w.filter(x => x.enabled && x.label === fileList).length === 1);

  for (const mode of ["List","Tiles","Content"]) {
    const previous = (await until(app,w => w.some(x => file(x) && x.label === "A branch")))
      .find(x => file(x) && x.label === "A branch");
    await hit(app,"View");
    await hit(app,mode);
    await hit(app,"A branch",x => file(x) && x.h !== previous.h);
    await until(app,w => w.some(x => file(x) && x.label === "A branch" && x.focused));
    await key(mode === "Tiles" ? "right" : "down");
    await waitSelected(rowName(0));
  }
  await hit(app,"Filter by name");
  await until(app,w => w.some(x => x.label === "Filter by name" && x.focused));
  await key("down");
  const filtered = await rpc(app);
  assert(selected(filtered,[rowName(0)]),"A focused text filter must retain the row selection");

  await hit(app,"Grid");
  await until(app,w => w.some(x => x.label === "Grid" && x.state?.selected));
  await pick("A branch");
  await key("right");
  const grid = await waitSelected(rowName(0));
  const cell = grid.find(w => file(w) && w.label === rowName(0));
  const below = grid.find(w => file(w) && /^row-/.test(w.label) && w.x === cell.x && w.y > cell.y);
  assert(below,"The Grid fixture must have a row below the focused tile");
  await key("down");
  await waitSelected(below.label);
  await key("home");
  await waitSelected("A branch");
  await key("enter");
  await until(app,w => w.some(x => x.y === 18 && x.label === "A branch" && x.state?.selected) && selected(w,["inside.txt"]));
  await key("right");
  await waitSelected("next.txt");
  return {groupedHome:true, inlineTree:true, shiftRange:true, pagedOffset:bottom, splitIsolation:true,
    listTilesContent:true, filterFocusIsolation:true, gridVertical:true, folderEntryKeptFocus:true};
}

async function verifySelectLoaded(app) {
  const selectLoaded = () => perform(app,"key",windows ? 65 : 97,2);
  const row = (widget, name) => widget.enabled && widget.label === name && typeof widget.state?.selected === "boolean";
  await hit(app,rowName(0),x => row(x,rowName(0)));
  await until(app,w => w.some(x => row(x,rowName(0)) && x.state.selected && x.focused));
  await selectLoaded();
  const picked = await until(app,w => w.some(x => row(x,rowName(1)) && x.state.selected));
  const visible = picked.filter(x => /^row-/.test(x.label) && row(x,x.label));
  assert(visible.length > 1 && visible.every(x => x.state.selected));

  await hit(app,"Filter by name");
  await until(app,w => w.some(x => x.label === "Filter by name" && x.focused));
  await selectLoaded();
  await perform(app,"query");
  await until(app,w => w.some(x => x.label === "Filter by name" && x.state?.value === "zqtest") && !w.some(x => row(x,rowName(0))));
  await selectLoaded();
  await perform(app,"key",windows ? 8 : 0xff08);
  await until(app,w => w.some(x => row(x,rowName(0)) && !x.state.selected));

  await hit(app,"Columns");
  await until(app,w => w.some(x => x.label === "Columns" && x.state?.selected));
  await clickColumnText(app,"A branch");
  await clickColumnText(app,"inside.txt");
  await until(app,w => w.some(x => x.label === "Browse in columns" && x.focused));
  await selectLoaded();
  const checked = await until(app,w => w.some(x => x.painted && /Selected 2(?![0-9])/.test(x.label)));
  return {rowCount, visibleSelection:visible.length, filterFocus:true,
    columnSelection:checked.find(x => x.painted && /Selected 2(?![0-9])/.test(x.label)).label};
}

async function verifyTypeahead(app) {
  const chosen = (w, name, region = () => true) => w.enabled && w.label === name && region(w) && w.state?.selected;
  const type = () => perform(app, "query");
  const selectStart = (region = () => true) => hit(app, rowName(0), region);
  const waitChosen = (name, region) => until(app, w => w.some(x => chosen(x, name, region)));

  await hit(app, "Sort ▾");
  await hit(app, "By type");
  await selectStart();
  await type();
  await waitChosen(jumpName);
  assert((await rpc(app)).find(x => x.label === fileList).state.offset_pixels > 0);

  await hit(app, "Split view");
  await selectStart(right);
  await type();
  await until(app, w => w.some(x => chosen(x, jumpName, left)) && w.some(x => chosen(x, jumpName, right)));
  await hit(app, "Split view");
  await until(app, w => w.filter(x => x.enabled && x.label === fileList).length === 1);

  for (const mode of ["List", "Tiles", "Content", "Grid"]) {
    if (mode !== "Grid") await hit(app, "View");
    await hit(app, mode);
    const isFile = x => x.enabled && x.y >= 195 && typeof x.state?.selected === "boolean" && x.label.endsWith(".txt");
    const visible = (await until(app,w => w.some(isFile))).find(isFile);
    await perform(app, "click", ...center(visible));
    await perform(app, "key", windows ? 36 : 0xff50);
    // Home can select a folder when another fixture added one above the files.
    await selectStart();
    await waitChosen(rowName(0));
    await type();
    await waitChosen(jumpName);
  }

  await hit(app, "Columns");
  await clickColumnText(app, rowName(0));
  await type();
  await until(app, w => w.some(x => x.painted && x.label === jumpName && x.x >= 950));
  assert((await rpc(app)).find(x => x.label === "Scroll column workspace").state.offset_pixels > 0);
  await hit(app, "Filter by name");
  await type();
  await until(app, w => w.some(x => x.label === "Filter by name" && x.state?.value === "zqtest"));
  return {multiCharacterPrefix:true, groupedDetails:true, splitFocus:true, cardAndListViews:true, filterFocus:true, miller:true};
}

async function verifyBranchReveal(app) {
  const enabled = label => w => w.enabled && w.label === label;
  const firstFile = enabled(rowName(0));
  const disclosure = w => w.enabled && w.label.endsWith("A branch") && w.state?.expanded === false;
  const collapse = w => w.enabled && w.label.endsWith("A branch") && w.state?.expanded === true;
  const initial = await until(app, w => w.some(firstFile) && w.some(disclosure));
  const before = initial.find(firstFile);
  const finishedY = before.y + before.h * 2;
  const positions = [before.y];
  await Promise.all([
    until(app, w => {
      const row = w.find(firstFile);
      if (row && positions.at(-1) !== row.y) positions.push(row.y);
      return row?.y === finishedY && w.some(enabled("inside.txt")) && w.some(enabled("next.txt"));
    }, 16),
    perform(app, "click", ...center(initial.find(disclosure))),
  ]);
  assert(positions.some(y => before.y < y && y < finishedY), "The next file must slide through an intermediate position");
  assert(positions.every((y, i) => i === 0 || positions[i - 1] < y), "Following rows should not jump backwards during expansion");
  await perform(app, "click", ...center((await rpc(app)).find(collapse)));
  await until(app, w => w.find(firstFile)?.y === before.y && !w.some(enabled("inside.txt")));
  return {positions};
}

async function verifyLargeCatalog(app) {
  const pages = [];
  for (const count of [32000,64000,96000]) {
    const loadMore = item => item.enabled && item.label === "Load more" && item.state?.loaded_items === count;
    const ready = (await until(app, w => w.some(loadMore), 300)).find(loadMore);
    if (process.env.TIGR_TEST_FOLDER_CATALOG === "1") {
      assert.equal(ready.state.reused_catalog, count !== 32000, "Only continuation pages reuse the catalog");
    }
    pages.push(count);
    await perform(app,"click",...center(ready));
  }
  await until(app,w => w.some(item => item.painted && item.label==="100000 items"),300);
  const first = (await until(app,w => w.some(item => item.enabled && item.label==="row-000000.txt")))
    .find(item => item.enabled && item.label==="row-000000.txt");
  await perform(app,"click",...center(first));
  await perform(app,"key",windows ? 35 : 0xff57);
  await until(app,w => w.some(item => item.enabled && item.label==="unique-054321.txt" && item.state?.selected),300);
  return {loaded:[...pages,100000],last:"unique-054321.txt"};
}

async function verifyDensity(app) {
  const rows = widgets => widgets.filter(w => w.enabled && /^row-\d+\.txt$/.test(w.label));
  const standard = await until(app, w => rows(w).length >= 18 && rows(w)[0]?.h === 26);
  await wheel(app, 320, 395, -480);
  const beforeZoom = await waitOffset(app, fileList, state => state.offset_pixels >= 40 && state.offset_pixels === state.target_pixels);
  await hit(app, "Sort ▾");
  await hit(app, "Extra compact");
  const compact = await until(app, w => rows(w).filter(row => row.h === 20).length > rows(standard).filter(row => row.h === 26).length);
  assert.equal(thumb(compact, fileList).state.offset_pixels, Math.floor(beforeZoom * 20 / 26));

  await hit(app, "View");
  await hit(app, "Alternating row backgrounds");
  const striped = await until(app, w => {
    const near = rows(w).slice(1, 4);
    return near.length === 3 && near.every((row, index) =>
      typeof row.state?.striped === "boolean" && (index === 0 || row.state.striped !== near[index - 1].state.striped));
  });
  assert(rows(striped).some(row => row.state?.striped));
  await hit(app, "View");
  await hit(app, "List");
  await until(app, w => rows(w).some(row => row.h === 18 && row.state?.striped));
  await hit(app, "Columns");
  await until(app, w => w.some(widget => widget.state?.row_height === 20));
  await hit(app, "Details");
  await close(app);

  const restored = await open();
  const frame = await until(restored, w => rows(w).some(row => row.h === 20 && row.state?.striped));
  await close(restored);
  return {standardRows:rows(standard).length, compactRows:rows(compact).length, restoredRows:rows(frame).length, details:20, list:18, columns:20, stripePersistence:true};
}

async function verifyAppearance(app) {
  const report = await exec(binary, ["--system-appearance"], {windowsHide:true, timeout:6000});
  const initial = Number(report.stdout.trim());
  assert([0,1,2,3].includes(initial));
  const openSettings = async (window) => {
    await hit(window, "⌄", w => w.y < 58);
    await hit(window, "Settings");
  };
  const effective = (window, dark, reduced) => until(window, widgets => widgets.some(w => w.label === "Motion" &&
    w.state?.effective_dark === dark && w.state?.effective_reduced === reduced), 300);
  await openSettings(app);
  await effective(app, Boolean(initial & 1), Boolean(initial & 2));
  let followed = initial;
  if (process.env.TIGR_TEST_PORTAL_STATE) {
    assert.equal(initial, 3, "Dark appearance and reduced motion must come from the isolated desktop portal");
    await writeFile(process.env.TIGR_TEST_PORTAL_STATE, "0\n");
    await effective(app, false, false);
    followed = 0;
  }
  const dark = !Boolean(followed & 1);
  await hit(app, dark ? "Dark" : "Light");
  await hit(app, "Motion");
  const reduced = !Boolean(followed & 2);
  await hit(app, reduced ? "Reduced motion" : "Full motion");
  await effective(app, dark, reduced);
  await hit(app, "Close settings");
  await close(app);
  const restarted = await open();
  await openSettings(restarted);
  await effective(restarted, dark, reduced);
  await close(restarted);
  return {initial, followed, explicitDark:dark, explicitReduced:reduced, persisted:true};
}

async function verifyVolumes(app) {
  await hit(app, "This PC", w => w.x < 150);
  const expected = (process.env.TIGR_TEST_EXPECTED_VOLUMES ?? "").split("|").filter(Boolean);
  const isVolume = w => w.enabled && w.x < 150 && w.state?.volume_total > 0;
  const capacityPainted = (widgets, row) => widgets.some(w => w.painted && w.x >= row.x && w.x < row.x + row.w &&
    w.y >= row.y + 27 && w.y < row.y + row.h && w.label.includes("free"));
  const readRows = async () => {
    const rows = new Map();
    const scrollbar = w => w.label === "This PC" && Number.isInteger(w.state?.offset_pixels);
    const complete = () => rows.size > 0 && expected.every(path => rows.has(path));
    const capture = widgets => {
      for (const row of widgets.filter(isVolume)) {
        if (capacityPainted(widgets, row)) rows.set(row.state.volume_path, row.state);
      }
      return complete();
    };
    const start = await until(app, widgets => capture(widgets) || (rows.size > 0 && widgets.some(scrollbar)), 300);
    const scroller = start.find(scrollbar);
    if (scroller && !complete()) {
      await wheel(app, 75, scroller.y + 65, -240);
      await until(app, capture, 300);
      await wheel(app, 75, scroller.y + 65, 240);
      await until(app, widgets => widgets.some(w => scrollbar(w) && w.state.offset_pixels === 0), 100);
    }
    return rows;
  };
  const results = [];
  for (const [path, state] of await readRows()) {
    const {stdout} = await exec(binary, ["--volume-usage", path], {windowsHide:true, timeout:7000});
    const [kind, total, used, available] = stdout.trim().split("|");
    assert.equal(kind, "volume");
    assert.equal(Number(total), state.volume_total);
    assert(Math.abs(Number(available) - state.volume_available) < 512 * 1024 * 1024);
    assert(Math.abs(Number(used) - state.volume_used) < 512 * 1024 * 1024);
    assert(state.volume_used + state.volume_available <= state.volume_total);
    assert.equal(state.volume_used_percent, Math.floor(100 * state.volume_used / state.volume_total));
    results.push({path, total:state.volume_total, used:state.volume_used, available:state.volume_available});
  }
  await hit(app, "Refresh drives", w => w.x < 180);
  await readRows();
  return results;
}

async function verifyPaneLocations(app) {
  const inPane = (widgets, secondary, path) => widgets.some(widget => widget.label === "Edit pane path" &&
    widget.enabled && widget.state?.secondary === secondary && widget.state?.path === path);
  const inspectPaths = (leftPath, rightPath) => until(app, w => inPane(w, false, leftPath) && inPane(w, true, rightPath));
  await hit(app, "Split view");
  await inspectPaths(root, root);
  await hit(app, "Edit pane path", w => w.state?.secondary === true);
  await until(app, w => w.some(widget => widget.label === "Enter a path" && widget.x > 500 && widget.focused));
  await perform(app, "query");
  await until(app, w => w.some(widget => widget.label === "Enter a path" && widget.state?.value === "zqtest"));
  await perform(app, "key", windows ? 13 : 0xff0d);
  await inspectPaths(root, join(root, "zqtest"));
  await until(app, w => w.some(widget => widget.label === "Pane destination.txt" && widget.x > 500));

  await hit(app, "Pane locations", w => w.x > 580);
  await hit(app, "Go to workspace root");
  await inspectPaths(root, root);
  await hit(app, "Pane locations", w => w.x < 580);
  await hit(app, "zqtest");
  await inspectPaths(join(root, "zqtest"), root);

  await hit(app, "View", w => w.y < 175);
  await hit(app, "Stack panes");
  await hit(app, "Edit pane path", w => w.state?.secondary === true && w.y > 375);
  await until(app, w => w.some(widget => widget.label === "Enter a path" && widget.y > 375 && widget.focused));
  await perform(app, "query");
  await perform(app, "key", windows ? 13 : 0xff0d);
  await inspectPaths(join(root, "zqtest"), join(root, "zqtest"));

  await hit(app, "Pane locations", w => w.y > 375);
  await hit(app, "Drives and folders…");
  await hit(app, "Use " + outside);
  await hit(app, "Open location");
  let newWindow;
  for (let i = 0; i < 100 && !newWindow; i++) {
    newWindow = app.log.match(/Workspace Tab window ready (\d+) Inspector port (\d+) token ([a-f0-9]+)/);
    if (!newWindow) await pause(80);
  }
  assert(newWindow, "The outside workspace should acknowledge a separate window");
  const [, pid, port, token] = newWindow;
  const child = {pid:Number(pid), port, token};
  if (!windows) child.xid = await x11id();
  try {
    await until(child, w => w.some(widget => widget.label === "Outside window.txt" && widget.enabled));
    await inspectPaths(join(root, "zqtest"), join(root, "zqtest"));
  } finally {
    if (child.peer) child.peer.stdin.end();
    await perform(child, "close");
  }
  return {rightPathEdit:true, rightRootMenu:true, leftRememberedLocation:true, stackedPathEdit:true, outsideWorkspaceWindow:true, otherPanePreserved:true};
}

const proof = {rowCount};
async function verifyScroll(app) {
  await waitOffset(app,fileList,s => s.offset_pixels === 0);
  if (!windows && wheelEvent) {
    // The preceding Workspace root click left the pointer outside the file list.
    await exec(wheelEvent,[app.xid,"300","390"],{timeout:5000});
    proof.wheelPositionWithoutMotion = await waitOffset(app,fileList,s => s.offset_pixels === 48 && s.offset_pixels === s.target_pixels);
    await wheel(app,300,390,480);
    await waitOffset(app,fileList,s => s.offset_pixels === 0);
  }
  const [intermediate] = await Promise.all([
    waitOffset(app,fileList,s => s.offset_pixels > 0 && s.offset_pixels < s.target_pixels),
    wheel(app,300,390,-480),
  ]);
  const settlingStarted = performance.now();
  proof.intermediateOffset = intermediate;
  const stopped = await waitOffset(app,fileList,s => s.offset_pixels > 0 && s.offset_pixels === s.target_pixels);
  proof.remainingSettleMs = Math.round(performance.now() - settlingStarted);
  proof.detailsOffset = stopped;
  assert(stopped >= 100);
  if (testPrecision && !windows) {
    assert(proof.remainingSettleMs < 1050, "X11 must advance animation using actual frame time");
  }
  if (windows) {
    await wheel(app,300,390,-10);
    const fine = await waitOffset(app,fileList,s => s.offset_pixels > stopped && s.offset_pixels === s.target_pixels);
    assert(fine - stopped < 12, "A high-resolution delta should move only a few pixels");
    proof.highResolutionPixels = fine - stopped;
    if (testPrecision) {
      for (let i = 0; i < 12; ++i) await wheel(app,300,390,-1);
      const fractional = await waitOffset(app,fileList,s => s.offset_pixels > fine && s.offset_pixels === s.target_pixels);
      assert(fractional - fine >= 2 && fractional - fine <= 8, "Subpixel events must accumulate without rounding each event up");
      for (let i = 0; i < 12; ++i) await wheel(app,300,390,1);
      await waitOffset(app,fileList,s => s.offset_pixels === fine && s.offset_pixels === s.target_pixels);
      proof.subpixelRoundTrip = fractional - fine;
    }
  }
  await wheel(app,300,390,480);
  await waitOffset(app,fileList,s => s.offset_pixels >= 0 && s.offset_pixels < stopped && s.offset_pixels === s.target_pixels);
  proof.reverseDirection = true;

  await hit(app,"Split view");
  await waitOffset(app,fileList,s => s.offset_pixels === 0,right);
  const beforeLeft = await waitOffset(app,fileList,s => s.offset_pixels === s.target_pixels,left);
  await wheel(app,650,390,-480);
  await waitOffset(app,fileList,s => s.offset_pixels >= 100 && s.offset_pixels === s.target_pixels,right);
  assert.equal(thumb(await rpc(app),fileList,left).state.offset_pixels,beforeLeft);
  proof.independentPane = true;
  if (!windows && wheelEvent) {
    const beforeRight = await waitOffset(app,fileList,s => s.offset_pixels === s.target_pixels,right);
    await exec(wheelEvent,[app.xid,"300","390","650","390"],{timeout:5000});
    const both = await until(app,w => {
      const a = thumb(w,fileList,left)?.state;
      const b = thumb(w,fileList,right)?.state;
      return a?.offset_pixels === beforeLeft + 48 && a.offset_pixels === a.target_pixels &&
        b?.offset_pixels === beforeRight + 48 && b.offset_pixels === b.target_pixels;
    });
    proof.batchedPaneDeltas = [thumb(both,fileList,left).state.offset_pixels - beforeLeft,
      thumb(both,fileList,right).state.offset_pixels - beforeRight];
  }

  await hit(app,"Split view");
  await hit(app,"Grid");
  const firstItem = x => x.label === rowName(0) && x.enabled;
  const first = (await until(app,w => w.some(firstItem))).find(firstItem);
  await wheel(app,300,390,120,true);
  await until(app,w => w.some(x => firstItem(x) && x.h > first.h));
  await waitOffset(app,gridList,s => s.offset_pixels === 0);
  await wheel(app,300,390,-480);
  await waitOffset(app,gridList,s => s.offset_pixels >= 100 && s.offset_pixels === s.target_pixels);
  proof.gridAndCtrlZoom = true;

  await hit(app,"Columns");
  await waitOffset(app,"Scroll column workspace",s => s.offset_pixels === 0);
  await wheel(app,280,390,-480);
  await waitOffset(app,"Scroll column workspace",s => s.offset_pixels >= 100);
  await wheel(app,280,390,480);
  await waitOffset(app,"Scroll column workspace",s => s.offset_pixels === 0);
  proof.millerBothDirections = true;
  if (testPan) await verifyColumnPan(app,proof);

}

try {
  const app = await open();
  if (testBranchReveal) {
    const rootLink = w => w.enabled && ["Workspace root", "Thư mục gốc"].includes(w.label);
    const widgets = await until(app,w => w.some(rootLink));
    await perform(app,"click",...center(widgets.find(rootLink)));
  } else await hit(app,"Workspace root");
  if (catalogRoot) {
    const result = await verifyLargeCatalog(app);
    await close(app);
    await writeFile(join(output,"catalog-100k-mcp.json"),JSON.stringify(result,null,2));
    console.log("PASS native Details loaded all 100000 entries and navigated to the last row.");
  } else if (testAnimationTrace) {
    if (process.env.TIGR_TEST_ANIMATION_INDEX === "1") {
      await hit(app, "Home", w => w.x < 165);
      await hit(app, "Local drives");
      await hit(app, "Workspace root");
    }
    const branch = await verifyBranchReveal(app);
    await verifyScroll(app);
    const workspaceTab = w => w.enabled && w.label === "workspace" && w.y === 18;
    await hit(app, "+");
    await until(app, w => w.filter(workspaceTab).length === 2);
    for (let i = 0; i < 6; i++) {
      await hit(app, "workspace", w => workspaceTab(w) && !w.state?.selected);
    }
    await close(app);
    const tracePath = process.env.TIGR_FILES_FRAME_TRACE;
    if (tracePath) {
      const trace = await readFile(tracePath, "utf8");
      const frames = trace.trim().split(/\r?\n/).slice(1,-1).map(line => line.split(",").map(Number));
      assert(frames.some(frame => frame[5] === 1), "A frame trace must record active animation");
      if (process.env.TIGR_TEST_ANIMATION_INDEX === "1") {
        assert(frames.some(frame => frame[5] === 1 && frame[6] === 1), "Animation must overlap the background index build");
      }
      if (process.env.TIGR_FILES_CHECK_REPAINT === "1") {
        assert.match(trace, /^# pixel_mismatches=0$/m);
      }
    }
    await writeFile(join(output,"animation-mcp.json"), JSON.stringify({branch, scroll:proof, tabSwitches:6},null,2));
    console.log("PASS native scroll, branch animation and repeated tab switches for a frame trace.");
  } else if (testAppearance) {
    const result = await verifyAppearance(app);
    await writeFile(join(output,"appearance-mcp.json"), JSON.stringify(result, null, 2));
    console.log("PASS desktop appearance lookup, explicit overrides and restart persistence.");
  } else if (testColumnMetadata) {
    const result = await verifyColumnMetadata(app);
    await close(app);
    await writeFile(join(output,"column-metadata-mcp.json"), JSON.stringify(result, null, 2));
    console.log("PASS Miller metadata, View options and readable narrow columns.");
  } else if (testQuickPreview) {
    const result = await verifyQuickPreview(app);
    await close(app);
    await writeFile(join(output,"quick-preview-mcp.json"), JSON.stringify(result, null, 2));
    console.log("PASS native Space preview for text, images and the focused split pane.");
  } else if (testPaneLocations) {
    const result = await verifyPaneLocations(app);
    await close(app);
    await writeFile(join(output,"pane-locations-mcp.json"), JSON.stringify(result, null, 2));
    console.log("PASS split-pane addresses, location menus and an outside workspace window without changing either pane.");
  } else if (testVolumes) {
    const result = await verifyVolumes(app);
    await close(app);
    await writeFile(join(output,"volumes-mcp.json"), JSON.stringify(result, null, 2));
    console.log("PASS native This PC volume bars, capacity values and refresh.");
  } else if (testDensity) {
    const result = await verifyDensity(app);
    await writeFile(join(output,"density-mcp.json"), JSON.stringify(result, null, 2));
    console.log("PASS native row density, zoom position, alternating backgrounds and restart persistence.");
  } else if (testBranchReveal) {
    const result = await verifyBranchReveal(app);
    await close(app);
    await writeFile(join(output,"branch-reveal-mcp.json"),JSON.stringify(result,null,2));
    console.log("PASS native inline branch reveal", result.positions);
  } else if (testSelectLoaded) {
    const result = await verifySelectLoaded(app);
    await close(app);
    await writeFile(join(output,"select-loaded-mcp.json"),JSON.stringify(result,null,2));
    console.log("PASS native Ctrl+A in the file list, filter, and focused child column.");
  } else if (testTypeahead) {
    const result = await verifyTypeahead(app);
    await close(app);
    await writeFile(join(output,"typeahead-mcp.json"),JSON.stringify(result,null,2));
    console.log("PASS native filename prefix selection, viewport reveal, and focus isolation.");
  } else if (testKeyboard) {
    const result = await verifyKeyboard(app);
    await close(app);
    await writeFile(join(output,"keyboard-mcp.json"),JSON.stringify(result,null,2));
    console.log("PASS native keyboard file selection, inline tree, paging, split panes and Grid.");
  } else {
    await verifyScroll(app);
    await close(app);
    await writeFile(join(output,"scroll-mcp.json"),JSON.stringify(proof,null,2));
    console.log("PASS MCP native scroll direction, intermediate positions, split pane isolation, zoom, and Miller scrolling.");
  }
} finally {
  for (const app of apps) {
    if (app.peer) app.peer.stdin.end();
    if (app.child.exitCode === null) app.child.kill();
  }
}
