import assert from "node:assert/strict";
import {execFile, spawn} from "node:child_process";
import {mkdir, mkdtemp, readFile, readdir, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {setTimeout as pause} from "node:timers/promises";
import {promisify} from "node:util";

import {singleEntryZip} from "./zip-fixture.mjs";

const exec = promisify(execFile);
const [binaryArg, inputArg, bridgeArg, outputArg] = process.argv.slice(2);
assert(binaryArg && inputArg && bridgeArg && outputArg,
  "Pass the extracted binary, native input helper, MCP adapter and evidence directory");
const [binary, input, bridge, output] = [binaryArg, inputArg, bridgeArg, outputArg].map(path => resolve(path));
const windows = process.platform === "win32";
const qa = await mkdtemp(join(output, "video-preview-mcp-"));
const root = join(qa, "workspace");
const scratch = join(qa, "scratch");
const state = join(qa, "state");
await mkdir(root);
await mkdir(scratch);
await mkdir(state);
const movie = await readFile("tests/fixtures/media/motion.mp4");
await writeFile(join(root, "Collection.zip"), singleEntryZip("Media/Movie.mp4", movie, {deflate: true}));

const app = spawn(binary, [root, "--inspect", "0"], {
  windowsHide: true,
  stdio: ["ignore", "pipe", "inherit"],
  env: {...process.env, TIGR_FILES_LANGUAGE: "en", LOCALAPPDATA: state,
    XDG_STATE_HOME: state, TMPDIR: scratch, TMP: scratch, TEMP: scratch}
});
let log = "";
app.stdout.on("data", chunk => { log += chunk; });
const evidence = {};
try {
  const auth = await waitFor("inspector", async () => log.match(/Inspector port (\d+) token ([a-f0-9]+)/));
  const targets = windows ? String(app.pid) : (await exec(input, ["0", "id", "0", "0"])).stdout.trim();

  async function send(action, x = 0, y = 0) {
    const args = [targets, action, String(x), String(y)];
    if (windows) {
      await exec("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", input, ...args],
        {windowsHide: true, timeout: 10000});
    } else {
      await exec(input, args, {timeout: 10000});
    }
  }

  async function inspect() {
    const adapter = spawn(process.execPath, [bridge, auth[1], auth[2]], {
      windowsHide: true, stdio: ["pipe", "pipe", "inherit"]
    });
    let result = "";
    adapter.stdout.on("data", chunk => { result += chunk; });
    const closed = new Promise((done, fail) => {
      adapter.once("error", fail);
      adapter.once("close", done);
    });
    adapter.stdin.end([
      {jsonrpc: "2.0", id: 1, method: "initialize", params: {protocolVersion: "2025-06-18"}},
      {jsonrpc: "2.0", id: 2, method: "tools/call", params: {name: "ui.inspect_tree", arguments: {}}}
    ].map(line => JSON.stringify(line)).join("\n") + "\n");
    assert.equal(await closed, 0);
    const response = JSON.parse(result.trim().split(/\r?\n/).at(-1));
    assert(!response.result.isError, JSON.stringify(response.result));
    return JSON.parse(response.result.content[0].text);
  }

  async function widget(label, predicate = () => true) {
    return waitFor(label, async () => (await inspect()).widgets.find(item =>
      item.label === label && item.enabled && predicate(item)));
  }

  async function click(label, predicate) {
    const item = await widget(label, predicate);
    await send("click", item.x + Math.floor(item.w / 2), item.y + Math.floor(item.h / 2));
  }

  async function clean() {
    await waitFor("staged media cleanup", async () =>
      !(await readdir(scratch)).some(name => name.startsWith(".tigr-files-media-")));
  }

  async function playing() {
    return widget("Playback position", item => item.state?.duration_seconds >= 12 && !item.state.paused);
  }

  await click("Workspace root");
  await click("Expand Collection.zip");
  await click("Expand Media");
  await click("Movie.mp4");
  await click("Play");
  await playing();
  await click("Pause");
  const timeline = await widget("Playback position", item => item.state?.paused === 1);
  await send("click", timeline.x + Math.floor(timeline.w * 3 / 4), timeline.y + 11);
  const sought = await widget("Playback position", item => item.state?.paused === 1 && item.state.position_seconds >= 9);
  evidence.pausedZipSeek = sought.state.position_seconds;

  await click("+");
  await clean();
  evidence.tabSwitchCleanup = true;
  const tabs = (await inspect()).widgets.filter(item => item.y === 18 && Object.hasOwn(item.state ?? {}, "selected"));
  assert.equal(tabs.length, 2);
  const original = tabs.reduce((left, right) => left.x < right.x ? left : right);
  await click(original.label, item => item.y === 18 && item.x === original.x);
  await widget("Play");
  assert(!(await inspect()).widgets.some(item => item.label === "Playback position"),
    "Returning to the tab should require an explicit Play action");
  await click("Play");
  await playing();
  await click("Preview", item => item.y < 110);
  await clean();
  evidence.hiddenPreviewCleanup = true;
  await click("Preview", item => item.y < 110);
  await click("Play");
  await playing();
  await send("close");
  await waitFor("native window exit", async () => app.exitCode === 0);
  await clean();
  evidence.closeWhilePlayingCleaned = true;
  await writeFile(join(output, "video-preview-mcp.json"), JSON.stringify(evidence, null, 2));
  console.log("MCP: ZIP video seek, media stopped on tab switch, hidden preview and window close.");
} finally {
  if (app.exitCode === null) app.kill();
}

async function waitFor(description, read) {
  for (let attempt = 0; attempt < 40; ++attempt) {
    const value = await read();
    if (value) return value;
    await pause(120);
  }
  throw Error("Timed out waiting for " + description);
}
