import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {randomBytes} from "node:crypto";
import {mkdir, mkdtemp, readFile, unlink, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {promisify} from "node:util";

const exec = promisify(execFile);
const linux = process.platform === "linux";
const binary = process.env.TIGR_NATIVE_BIN;
assert(binary, "Set TIGR_NATIVE_BIN to the native launcher");
const fixture = await mkdtemp(resolve("out/shell-fixture-"));
const options = {windowsHide: true, timeout: 20000, env: {...process.env}};
const opened = join(fixture, "opened.txt");
const chosen = join(fixture, "chosen.txt");
const suffix = randomBytes(10).toString("hex");
const extension = linux ? ".txt" : ".tigrqa" + suffix;
const name = "Tài liệu thử" + extension;
await writeFile(join(fixture, name), "Tệp thử");
async function operation(action, app = "", path = name) {
  const args = ["--shell-worker", fixture, path, action, app];
  const {stdout, stderr} = await exec(binary, args, options);
  const results = stdout.trim().split(/\r?\n/);
  assert(results.length > 0 && results[0], stderr);
  return results;
}
const decode = (text) => Buffer.from(text, "hex").toString();
async function waitOpened(path) {
  for (let i = 0; i < 100; i++) {
    try {
      return await readFile(path, "utf8");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error("The registered test application never recorded its argument");
}
async function testDefault() {
  const result = await operation("open");
  assert.equal(result[0], "opened", result[1] ? decode(result[1]) : undefined);
  assert.equal(await waitOpened(opened), join(fixture, name));
}

const properties = await operation("properties");
assert.equal(properties[0], "properties");
assert.equal(properties[2], "file");
assert.equal(Number(properties[3]), Buffer.byteLength("Tệp thử"));
assert(Number(properties[4]) > 0);
assert(decode(properties[1]).endsWith(name));
assert.equal((await operation("open", "", "../missing.txt"))[0], "error");

if (linux) {
  await mkdir(join(fixture, "data", "applications"), {recursive: true});
  await mkdir(join(fixture, "config"));
  const one = "tigr-test-one.desktop";
  const two = "tigr-test-two.desktop";
  await writeFile(join(fixture, "handler.sh"), 'printf %s "$1" > "$2"\n');
  for (const [id, title, log] of [[one, "Ứng dụng thử A", "opened.txt"], [two, "Ứng dụng thử B", "chosen.txt"]]) {
    const desktop = [
      "[Desktop Entry]", "Type=Application", "Name=" + title,
      'Exec=/bin/sh "' + join(fixture, "handler.sh") + '" %f "' + join(fixture, log) + '"',
      "MimeType=text/plain;", "Terminal=false", ""
    ].join("\n");
    await writeFile(join(fixture, "data", "applications", id), desktop);
  }
  await writeFile(join(fixture, "data", "applications", "mimeinfo.cache"), "[MIME Cache]\ntext/plain=" + one + ";" + two + ";\n");
  await writeFile(join(fixture, "config", "mimeapps.list"), "[Default Applications]\ntext/plain=" + one + ";\n[Added Associations]\ntext/plain=" + one + ";" + two + ";\n");
  options.env.XDG_DATA_HOME = join(fixture, "data");
  options.env.XDG_CONFIG_HOME = join(fixture, "config");
  options.env.XDG_DATA_DIRS = "/usr/share";
  await testDefault();
  const [state, ...rows] = await operation("apps");
  assert.equal(state, "apps");
  assert(rows.some(row => row.split("|").map(decode).join("|") === two + "|Ứng dụng thử B"));
  assert.equal((await operation("open-app", two))[0], "opened");
  assert.equal(await waitOpened(chosen), join(fixture, name));
  assert.equal((await operation("open-app", "not-a-handler.desktop"))[0], "error");
  await unlink(chosen);
  const {stdout, stderr} = await exec("xvfb-run", ["-a", binary, fixture, "--smoke-choose-app", join(fixture, "chooser")], options);
  assert.match(stdout, /selected and opened a registered desktop application/, stderr);
  assert.equal(await waitOpened(chosen), join(fixture, name));
} else {
  const handler = join(fixture, "handler.mjs");
  await writeFile(handler, 'import {writeFileSync} from "node:fs"; writeFileSync(' + JSON.stringify(opened) + ', process.argv[2]);\n');
  const id = "TigrFiles.Test." + suffix;
  const base = "HKCU\\Software\\Classes\\";
  const extensionKey = base + extension;
  const programKey = base + id;
  const reg = (...args) => exec("reg.exe", args, options);
  await assert.rejects(reg("query", extensionKey));
  await assert.rejects(reg("query", programKey));
  const created = [];
  try {
    await reg("add", extensionKey, "/ve", "/d", id, "/f");
    created.push(extensionKey);
    await reg("add", programKey + "\\shell\\open\\command", "/ve", "/d", '"' + process.execPath + '" "' + handler + '" "%1"', "/f");
    created.push(programKey);
    await testDefault();
  } finally {
    for (const key of created.reverse()) {
      await reg("delete", key, "/f");
    }
  }
}
console.log((linux ? "Debian" : "Windows") + ": Unicode path, verified properties and registered desktop application launch passed.");
