import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {access, mkdir, mkdtemp, readFile, rm, symlink, writeFile} from "node:fs/promises";
import {dirname, join, resolve} from "node:path";
import {promisify} from "node:util";

const binary = process.env.TIGR_NATIVE_BIN;
assert(process.platform === "linux" && binary, "Set TIGR_NATIVE_BIN to the extracted Debian launcher");
const register = join(dirname(resolve(binary)), "register-launcher.sh");
const exec = promisify(execFile);
const qa = await mkdtemp(resolve(process.env.TIGR_TEST_VOLUME ?? "out", "folder-default-"));
const config = join(qa, "config");
const data = join(qa, "data");
const system = join(qa, "system");
const apps = join(data, "applications");
const defaults = join(config, "mimeapps.list");
const desktop = "org.daomai.TigrFiles.desktop";
const first = "org.example.Previous.desktop";
const second = "org.example.Alternate.desktop";
const env = {
  ...process.env, HOME: qa, XDG_CONFIG_HOME: config, XDG_CONFIG_DIRS: system,
  XDG_DATA_HOME: data, XDG_DATA_DIRS: system, XDG_CURRENT_DESKTOP: "TigrQA",
  DESKTOP_SESSION: "tigrqa", LC_ALL: "C",
};
const run = (...args) => exec("sh", [register, ...args], {env});
const query = async type => (await exec("xdg-mime", ["query", "default", type], {env})).stdout.trim();
const gioDefault = async () => (await exec("gio", ["mime", "inode/directory"], {env})).stdout.split("\n")[0];
const base = `[Default Applications]\ninode/directory=${first};${second};\napplication/zip=${second};\n` +
  `[Added Associations]\ninode/directory=${second};\n`;

try {
  await mkdir(config);
  await mkdir(system);
  await mkdir(apps, {recursive: true});
  for (const app of [first, second]) {
    await writeFile(join(apps, app), `[Desktop Entry]\nType=Application\nName=${app}\nExec=/bin/true %f\n` +
      "MimeType=inode/directory;application/zip;\n");
  }
  await exec("update-desktop-database", [apps], {env});
  await writeFile(defaults, base);
  assert.equal(await query("inode/directory"), first);
  await assert.rejects(run("set-default"), /Register Tigr Files first/);
  await run("install");
  assert.equal(await query("inode/directory"), first);
  await run("set-default");
  assert.equal(await query("inode/directory"), desktop);
  assert((await gioDefault()).endsWith(desktop), "GIO should agree with xdg-mime");
  assert.equal(await query("application/zip"), second);
  const enabled = base.replace(`inode/directory=${first}`, `inode/directory=${desktop};${first}`);
  assert.equal(await readFile(defaults, "utf8"), enabled);
  await Promise.all([run("set-default"), run("set-default")]);
  assert.equal(await readFile(defaults, "utf8"), enabled);
  await run("restore-default");
  assert.equal(await readFile(defaults, "utf8"), base);
  assert.equal(await query("inode/directory"), first);

  const override = join(config, "tigrqa-mimeapps.list");
  await writeFile(override, `[Default Applications]\ninode/directory=${second};\n`);
  assert.equal(await query("inode/directory"), second);
  await assert.rejects(run("set-default"), /The desktop did not select Tigr Files/);
  assert.equal(await readFile(defaults, "utf8"), base, "Failed selection rolls back the configuration");
  await rm(override);

  await run("set-default");
  await writeFile(defaults, enabled.replace(`${desktop};${first};${second}`, `${second};${desktop};${first}`));
  await run("remove");
  assert.equal(await query("inode/directory"), second, "Uninstall preserves a newer desktop choice");
  assert.equal(await query("application/zip"), second);
  await assert.rejects(access(join(apps, desktop)), {code: "ENOENT"});

  await rm(defaults);
  await writeFile(join(system, "mimeapps.list"), base);
  await run("install");
  assert.equal(await query("inode/directory"), first);
  await run("set-default");
  assert.equal(await query("inode/directory"), desktop);
  await run("restore-default");
  assert.equal(await query("inode/directory"), first, "Removing the override exposes the inherited default");

  await rm(defaults);
  await symlink(join(system, "mimeapps.list"), defaults);
  await assert.rejects(run("set-default"), /Expected a regular file/);
  assert.equal(await readFile(defaults, "utf8"), base);
} finally {
  await rm(qa, {recursive: true});
}
console.log("XDG folder default install, verification, rollback, restore and uninstall passed.");
