import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {mkdir, mkdtemp, rm, symlink, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {promisify} from "node:util";

const exec = promisify(execFile);
const binary = process.env.TIGR_NATIVE_BIN;
assert(binary, "Set TIGR_NATIVE_BIN to the native launcher");
const fixture = await mkdtemp(join(tmpdir(), "tigr-machine-tree-"));
const root = join(fixture, "directories");
const outside = join(fixture, "outside");
const entries = Array.from({length: 166}, (_, index) => "Thư mục " + String(index).padStart(3, "0"));

async function listing(relative = "", known = "", cursor = "") {
  const {stdout} = await exec(binary, ["--folder-worker", root, relative, "tree", known, ...(cursor ? [cursor] : [])],
    {windowsHide: true, timeout: 15000});
  const [header, ...records] = stdout.trimEnd().split(/\r?\n/);
  const [kind, stamp, next] = header.split("|");
  const rows = records.map(record => {
    const [type, , , name, hidden] = record.split("|");
    assert.equal(type, "folder");
    return {name: Buffer.from(name, "hex").toString("utf8"), hidden: hidden === "1"};
  });
  return {kind, stamp, next, rows};
}

try {
  await mkdir(root);
  await mkdir(outside);
  await mkdir(join(root, ".Hidden"));
  await mkdir(join(root, "Empty"));
  await writeFile(join(root, "README.txt"), "");
  await symlink(outside, join(root, "Shortcut"), process.platform === "win32" ? "junction" : "dir");
  await Promise.all(entries.map(name => mkdir(join(root, name))));
  const first = await listing();
  assert.equal(first.kind, "tree");
  assert.equal(first.rows.length, 160);
  assert(first.stamp && first.next);
  assert.deepEqual(await listing("", first.stamp), {kind: "unchanged", stamp: undefined, next: undefined, rows: []});
  const last = await listing("", first.stamp, first.next);
  assert.equal(last.kind, "tree");
  assert.equal(last.next, undefined);
  assert.equal(last.stamp, first.stamp);
  const all = [...first.rows, ...last.rows];
  assert.deepEqual(all.map(row => row.name).sort(), [".Hidden", "Empty", ...entries].sort());
  assert.equal(all.find(row => row.name === ".Hidden").hidden, true);
  assert.deepEqual((await listing("Empty")).rows, []);
  assert.equal((await listing("Shortcut")).kind, "error");
  await mkdir(join(root, "Version mới"));
  assert.equal((await listing("", first.stamp, first.next)).kind, "changed");
  assert.notEqual((await listing("", first.stamp)).stamp, first.stamp);
  console.log("Machine tree: directory-only pages, hidden names, links, cache validation and changed cursors passed");
} finally {
  await rm(fixture, {recursive: true, force: true});
}
