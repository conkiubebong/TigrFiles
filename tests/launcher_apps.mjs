import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {mkdir, mkdtemp, readFile, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {setTimeout as pause} from "node:timers/promises";
import {promisify} from "node:util";

const binary = process.env.TIGR_NATIVE_BIN;
assert(binary, "Set TIGR_NATIVE_BIN to the packaged native launcher");
const run = promisify(execFile);
const env = {...process.env};
const linux = process.platform === "linux";
let marker = env.TIGR_APP_TEST_MARKER;
const name = env.TIGR_APP_TEST_NAME || "Tigr QA Ứng dụng";
if (linux) {
  const data = await mkdtemp(join(tmpdir(), "tigr-app-list-"));
  const apps = join(data, "applications");
  const runner = join(data, "run");
  marker = join(data, "opened");
  env.XDG_DATA_DIRS = data;
  env.XDG_DATA_HOME = data;
  await mkdir(apps);
  await writeFile(runner, "#!/bin/sh\nprintf 'launched' > \"" + marker + "\"\n");
  await writeFile(join(apps, "tigr-qa-visible.desktop"),
    "[Desktop Entry]\nType=Application\nName=" + name + "\nExec=/bin/sh " + runner + "\n");
  await writeFile(join(apps, "tigr-qa-hidden.desktop"),
    "[Desktop Entry]\nType=Application\nName=Hidden Tigr QA\nNoDisplay=true\nExec=/bin/true\n");
}

async function shell(command, id = "") {
  const result = await run(binary, ["--shell-worker", "", "", command, id], {env, timeout: 22000, windowsHide:true});
  return result.stdout.trim().split(/\r?\n/);
}
const [status, ...rows] = await shell("registered-apps");
assert.equal(status, "registered-apps");
const apps = rows.map(row => row.split("|").map(value => Buffer.from(value, "hex").toString("utf8")));
assert(apps.length > 0, "Expected apps in the desktop environment");
assert(!apps.some(([id]) => id === "tigr-qa-hidden.desktop"));
assert.equal((await shell("launch-registered-app", "tigr-test-app-does-not-exist"))[0], "error");
if (marker) {
  const fixture = apps.find(([, label]) => label === name);
  assert(fixture, "Missing the registered QA application");
  assert.equal((await shell("launch-registered-app", fixture[0]))[0], "opened");
  let received = "";
  for (let attempt = 0; attempt < 30 && !received; attempt++) {
    received = await readFile(marker, "utf8").catch(() => "");
    if (!received) await pause(100);
  }
  assert.equal(received, "launched");
}
console.log("Desktop application catalogue and unavailable app rejection passed." +
  (marker ? " The registered fixture launched." : ""));