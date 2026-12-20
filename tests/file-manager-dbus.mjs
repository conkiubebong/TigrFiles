import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {access, chmod, copyFile, mkdir, mkdtemp, readdir, readFile, stat, unlink, writeFile} from "node:fs/promises";
import {dirname, join, resolve} from "node:path";
import {fileURLToPath, pathToFileURL} from "node:url";
import {setTimeout as pause} from "node:timers/promises";
import {promisify} from "node:util";

const exec = promisify(execFile);
const binary = process.env.TIGR_NATIVE_BIN;
assert(process.platform === "linux" && binary, "Set TIGR_NATIVE_BIN to the Debian launcher");
const name = "org.freedesktop.FileManager1";
const servicePath = "/org/freedesktop/FileManager1";
const script = fileURLToPath(import.meta.url);

if (!process.env.TIGR_TEST_REVEAL_ROOT) {
  const root = await mkdtemp(resolve(process.env.TIGR_TEST_VOLUME ?? "out", "file-manager-dbus-"));
  const env = {
    ...process.env, TIGR_NATIVE_BIN: resolve(binary), TIGR_TEST_REVEAL_ROOT: root, HOME: root,
    XDG_STATE_HOME: join(root, "state"), XDG_DATA_HOME: join(root, "data"),
    XDG_DATA_DIRS: join(root, "system"), XDG_CONFIG_HOME: join(root, "config"),
    TIGR_FILES_LANGUAGE: "en"
  };
  await mkdir(join(env.XDG_DATA_HOME, "dbus-1", "services"), {recursive:true});
  const {stdout} = await exec("xvfb-run", ["-a", "dbus-run-session", "--", process.execPath, script], {env, timeout:90000});
  process.stdout.write(stdout);
} else {
  await testService(process.env.TIGR_TEST_REVEAL_ROOT);
}

async function testService(root) {
  const bundle = join(root, "bundle with spaces");
  const logDir = join(root, "windows");
  const workspace = join(root, "Tệp thử");
  const folder = join(workspace, "Thư mục");
  const item = join(workspace, "Báo cáo #1.txt");
  const child = join(folder, "Child.txt");
  const registration = join(bundle, "register-launcher.sh");
  const serviceDir = join(process.env.XDG_DATA_HOME, "dbus-1", "services");
  const descriptor = join(serviceDir, name + ".service");

  await Promise.all([mkdir(bundle), mkdir(logDir), mkdir(folder, {recursive:true}), mkdir(serviceDir, {recursive:true})]);
  for (const file of ["tigr-files-dbus", "register-launcher.sh"]) {
    const source = join(dirname(binary), file);
    await copyFile(source, join(bundle, file));
    const {mode} = await stat(source);
    await chmod(join(bundle, file), mode);
  }
  const launcher = [
    "#!/bin/sh",
    'exec "$TIGR_NATIVE_BIN" "$@" --inspect 0 > "$TIGR_TEST_REVEAL_ROOT/windows/$$.log" 2>&1',
    ""
  ].join("\n");
  await writeFile(join(bundle, "tigr-files"), launcher, {mode:0o755});
  await Promise.all([writeFile(item, "local fixture"), writeFile(child, "child fixture")]);
  const action = arg => exec("sh", [registration, arg], {timeout:5000});
  const call = (method, uris) => exec("dbus-send", ["--session", "--print-reply", "--reply-timeout=5000",
    "--dest="+name, servicePath, name+"."+method, "array:string:"+uris.join(","), "string:"]);
  const uri = path => pathToFileURL(path).href;

  async function inspectNew(before, predicate) {
    for (let attempt=0; attempt<100; attempt++) {
      for (const file of await readdir(logDir)) {
        if (before.includes(file)) continue;
        const auth = (await readFile(join(logDir, file), "utf8")).match(/Inspector port (\d+) token ([a-f0-9]+)/);
        if (!auth) continue;
        const snapshot = await fetch("http://127.0.0.1:"+auth[1]+"/snapshot",
          {headers:{Authorization:"Bearer "+auth[2]}, signal:AbortSignal.timeout(2000)}).then(r=>r.json());
        if (predicate(snapshot)) return;
      }
      await pause(65);
    }
    assert.fail("The requested native window did not show the expected item");
  }

  try {
    const foreign = "[D-BUS Service]\nName="+name+"\nExec=/bin/false\n";
    await writeFile(descriptor, foreign);
    await assert.rejects(action("enable-reveal"), /Another file manager owns/);
    await assert.rejects(action("disable-reveal"), /Another file manager owns/);
    assert.equal(await readFile(descriptor, "utf8"), foreign);
    await unlink(descriptor);
    await action("enable-reveal");
    assert.match(await readFile(descriptor,"utf8"), /Name=org\.freedesktop\.FileManager1/);

    await assert.rejects(call("ShowItems", [uri(item), "https://example.invalid/file"]), /InvalidArgs/);
    assert.deepEqual(await readdir(logDir), [], "Invalid batches do not launch a partial request");
    await assert.rejects(call("ShowFolders", [uri(item)]), /InvalidArgs/);
    await call("ShowItems", [uri(item),uri(folder)]);
    await assert.rejects(exec(join(bundle, "tigr-files-dbus"), [join(bundle, "tigr-files")], {timeout:5000}),
      /Unable to acquire org\.freedesktop\.FileManager1/);
    for (const label of ["Báo cáo #1.txt", "Thư mục"]) {
      await inspectNew([], s => s.widgets.some(w => w.label===label && w.state?.selected));
    }
    let before = await readdir(logDir);
    await call("ShowFolders", [uri(folder)]);
    await inspectNew(before, s => s.widgets.some(w => w.label==="Child.txt"));
    before = await readdir(logDir);
    await call("ShowItemProperties", [uri(item)]);
    await inspectNew(before, s => s.texts.some(t => t.text.includes("Báo cáo #1.txt")) &&
      s.texts.some(t => t.text==="Properties") && s.texts.some(t => t.text.includes("Unix permissions")));

    await action("disable-reveal");
    await assert.rejects(access(descriptor), {code:"ENOENT"});
    console.log("D-Bus activation and native ShowItems, ShowFolders and ShowItemProperties passed.");
  } finally {
    for (const file of await readdir(logDir)) {
      const pid = Number(file.match(/^(\d+)\.log$/)?.[1]);
      if (Number.isSafeInteger(pid)) {
        try { process.kill(pid); } catch (error) { if (error.code!=="ESRCH") throw error; }
      }
    }
  }
}
