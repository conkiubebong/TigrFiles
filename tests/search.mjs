import assert from "node:assert/strict";
import {execFile, spawn} from "node:child_process";
import {mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, stat, truncate, writeFile} from "node:fs/promises";
import {join, resolve, sep} from "node:path";
import {setTimeout as pause} from "node:timers/promises";
import {promisify} from "node:util";

const exec = promisify(execFile);
const linux = process.platform === "linux";
const binary = process.env.TIGR_NATIVE_BIN;
assert(binary, "Set TIGR_NATIVE_BIN to the native launcher");
const temporary = await mkdtemp(resolve("out/search-index-"));
const localRoot = join(temporary, "Tệp thử");
const external = join(temporary, "Kho phụ");
const nested = join(localRoot, "Thư mục con");
const cache = join(temporary, "Chỉ mục");
await mkdir(localRoot);
await mkdir(cache);
await mkdir(external);
await mkdir(nested);
const original = ["Báo cáo.txt", "Báo cáo.txt dự thảo", "A Báo cáo.txt"];
for (const name of original) {
  await writeFile(join(localRoot, name), "nguồn");
}
const options = {windowsHide: true, timeout: 30000};
const root = localRoot;
const externalRoot = external;
const nestedRoot = nested;
const index = cache;
const run = async (args) => {
  const {stdout, stderr} = await exec(binary, args, options);
  assert.equal(stderr, "");
  return stdout.trim().split(/\r?\n/);
};
const build = async (slot, places = []) => assert.deepEqual(await run(["--search-index-build", root, index, slot, ...places]), ["ready"]);
const query = async (slot, needle, places = []) => {
  const [status, unreadable, ...rows] = await run(["--search-index-query", root, index, slot, needle, ...places]);
  assert.equal(status, "complete");
  assert.equal(unreadable, "0");
  return rows.map(row => {
    const fields = row.split("|");
    assert.equal(fields.length, 5);
    assert(Number(fields[2]) > 0, "Search results include live modification time");
    const name = Buffer.from(fields[3], "hex").toString();
    return places.length ? [name, Number(fields[4])] : name;
  });
};
await build("1");
assert.deepEqual(await query("1", "BÁO CÁO.TXT"), original);
assert.deepEqual(await query("1", "dự thảo"), [original[1]]);
await rename(join(localRoot, original[0]), join(localRoot, "Báo cáo mới.txt"));
assert.deepEqual(await query("1", "BÁO CÁO.TXT"), original.slice(1));
assert.deepEqual(await query("1", "mới.txt"), []);
await build("0");
assert.deepEqual(await query("0", "MỚI.TXT"), ["Báo cáo mới.txt"]);
assert.deepEqual(await query("1", "MỚI.TXT"), []);

const machinePlaces = ["--machine-scope"];
for (let i = 0; i < 6; i++) {
  const place = join(temporary, "Volume " + i);
  await mkdir(join(place, ".cache"), {recursive:true});
  await writeFile(join(place, "machine-" + i + ".txt"), "local drive fixture");
  await writeFile(join(place, ".cache", "machine-private-" + i + ".txt"), "excluded from machine scans");
  machinePlaces.push(place);
}
machinePlaces.push(nestedRoot);
await writeFile(join(nestedRoot, "machine-nested.txt"), "nested scope fixture");
await build("1", machinePlaces);
assert.deepEqual(await query("1", "machine-", machinePlaces), [
  ...Array.from({length:6}, (_, i) => ["machine-" + i + ".txt", i + 1]),
  ["machine-nested.txt", 7],
]);
assert.deepEqual(await query("1", "regex:^machine-[02][.]txt$", machinePlaces), [["machine-0.txt", 1], ["machine-2.txt", 3]]);
await assert.rejects(run(["--search-index-query", root, index, "1", "machine-", machinePlaces[0], ...machinePlaces.slice(1).reverse()]));
const machineFile = join(index, "drive-names-1.idx");
await truncate(machineFile, (await stat(machineFile)).size - 1);
await assert.rejects(run(["--search-index-query", root, index, "1", "machine-", ...machinePlaces]));
console.log("Machine scope covers six roots and a nested root once, excludes caches, and rejects a mismatched scope.");

const privateFolder = join(root, "machine-private");
const adjacent = join(root, "machine-private-neighbor");
const relocatedRoot = join(privateFolder, "selected-root");
await mkdir(relocatedRoot, {recursive:true});
await mkdir(adjacent);
await writeFile(join(privateFolder, "scope-filter-hidden.txt"), "blocked subtree");
await writeFile(join(relocatedRoot, "scope-filter-nested.txt"), "blocked even when separately indexed");
await writeFile(join(adjacent, "scope-filter-kept.txt"), "neighboring folder stays visible");
const exclusion = process.platform === "win32" ? privateFolder.toUpperCase() : privateFolder;
const filtered = ["--machine-scope", relocatedRoot, "--exclude-from-index", exclusion];
await build("1", filtered);
assert.deepEqual(await query("1", "scope-filter", filtered), [["machine-private-neighbor/scope-filter-kept.txt", 0]]);
await assert.rejects(run(["--search-index-query", root, index, "1", "scope-filter", "--machine-scope", relocatedRoot]));
await build("0");
assert.deepEqual((await query("0", "scope-filter")).sort(), [
  "machine-private-neighbor/scope-filter-kept.txt", "machine-private/scope-filter-hidden.txt", "machine-private/selected-root/scope-filter-nested.txt",
].sort());
console.log("Machine exclusions skip descendants and nested roots, preserve neighboring folders, and leave workspace searches intact.");

if (process.env.TIGR_TEST_SHARDED_SEARCH === "1") {
  const bulk = await mkdtemp(join(temporary, "bulk-drive-"));
  const small = await mkdtemp(join(temporary, "other-drive-"));
  const sandbox = await realpath(temporary);
  try {
    const padding = "b".repeat(105);
    const marker = "bulk-final-result.txt";
    for (let partition = 0; partition < 72; partition++) {
      const folder = join(bulk, "area-" + partition + "-" + "a".repeat(130), "level-" + "b".repeat(115));
      await mkdir(folder, {recursive:true});
      for (let start = 0; start < 270; start += 90) {
        await Promise.all(Array.from({length:90}, (_, offset) => writeFile(join(folder,
          `ranked-${String(start + offset).padStart(5, "0")}-${padding}.txt`), "")));
      }
      if (partition === 71) await writeFile(join(folder, marker), "late drive entry");
    }
    await writeFile(join(small, "ranked"), "exact match on another drive");
    const scope = ["--machine-scope", bulk, small];
    await build("1", scope);
    assert((await stat(machineFile)).size > 16 * 1024 * 1024);
    const [, , tail] = await run(["--search-index-query", root, index, "1", marker, ...scope]);
    assert(Buffer.from(tail.split("|")[3], "hex").toString().endsWith("/" + marker));
    const [status, skipped, ...ranked] = await run(["--search-index-query", root, index, "1", "ranked", ...scope]);
    assert.equal(status, "limited");
    assert.equal(skipped, "0");
    assert.equal(ranked.length, 250);
    assert.deepEqual(ranked[0].split("|").slice(3), [Buffer.from("ranked").toString("hex"), "2"]);
    console.log("A machine index beyond 16 MiB finds late entries across 72 sibling directories and ranks an exact hit across volumes first.");
  } finally {
    for (const path of [bulk, small]) {
      assert((await realpath(path)).startsWith(sandbox + sep));
      await rm(path, {recursive:true});
    }
  }
}

if (process.env.TIGR_TEST_STREAM_DIRECTORY === "1") {
  const flat = await mkdtemp(join(temporary, "flat-drive-"));
  try {
    for (let start = 0; start < 100000; start += 250) {
      await Promise.all(Array.from({length:250}, (_, i) => writeFile(join(flat,
        "stream-row-" + String(start + i).padStart(5,"0") + ".txt"), "")));
    }
    const scope = ["--machine-scope", flat];
    await build("0", scope);
    const last = "stream-row-99999.txt";
    const endpoints = await query("0", "regex:^stream-row-(00000|99999)[.]txt$", scope);
    assert.deepEqual(endpoints.sort(), [["stream-row-00000.txt", 1], [last, 1]]);
    const snapshot = await readFile(join(index, "drive-names-0.idx"), "ascii");
    const footer = Number(snapshot.slice(-9).trim());
    const records = snapshot.slice(0, -9 - footer).split("\n");
    assert.equal(records.filter(row => row.includes("|1|")).length, 100000);
    console.log("A single directory of 100,000 files is indexed completely and both endpoints can be queried.");
  } finally {
    assert((await realpath(flat)).startsWith((await realpath(temporary)) + sep));
    await rm(flat, {recursive:true});
  }
}
await writeFile(join(localRoot, "Ảnh.txt"), "chính");
await writeFile(join(external, "Ảnh.txt"), "phụ");
await writeFile(join(nested, "Ảnh.txt"), "tệp có hai đường tìm");
const places = [externalRoot, nestedRoot];
await build("1", places);
assert.deepEqual(await query("1", "ẢNH.TXT", places), [
  ["Ảnh.txt", 0], ["Thư mục con/Ảnh.txt", 0], ["Ảnh.txt", 1]
]);
await rename(external, join(temporary, "Đã ngắt kết nối mô phỏng"));
assert.deepEqual(await query("1", "ẢNH.TXT", places), [["Ảnh.txt", 0], ["Thư mục con/Ảnh.txt", 0]]);
console.log((linux ? "Debian" : "Windows") + ": snapshot reuse, Unicode matching, ranking, live results, refresh, multiple roots, overlapping roots and live location loss passed.");

if (process.env.TIGR_TEST_SEARCH_PATTERNS === "1") {
  for (const name of ["IMG_é001.jpg", "IMG_é0001.jpg", "DOC12.txt", "doc99.txt", "doc123.txt", "DOC1.txt", "Budget, revised.txt"]) {
    await writeFile(join(localRoot, name), "indexed");
  }
  await build("0");
  const wildcard = await query("0", "IMG_????.jpg | DOC12.txt, DOC1.txt");
  assert.deepEqual(wildcard.slice(0, 2).sort(), ["DOC1.txt", "DOC12.txt"]);
  assert.deepEqual(wildcard.slice(2), ["IMG_é001.jpg"]);
  assert.deepEqual((await query("0", "regex:^(doc|misc)[0-9]{2,3}[.]txt$")).sort(), ["DOC12.txt", "doc99.txt", "doc123.txt"].sort());
  assert.deepEqual(await query("0", "re:(?-i:^[A-Z]+[0-9]{2}[.]txt$)"), ["DOC12.txt"]);
  assert.deepEqual(await query("0", "literal:Budget, revised"), ["Budget, revised.txt"]);
  assert.deepEqual(await query("0", "DOC12.txt | *.txt").then(results => results.filter(name => name === "DOC12.txt")), ["DOC12.txt"]);
  for (const pattern of ["re:[", "regex:  ", "a".repeat(1025)]) {
    assert.deepEqual(await run(["--search-index-query", root, index, "0", pattern]), ["invalid-query", "0"]);
  }
  console.log("Filename alternatives, Unicode wildcard, regex modifiers, literal punctuation, deduplication and invalid input passed.");
}

if (process.env.TIGR_TEST_SAVED_SEARCH === "1") {
  const restartRoot = join(temporary, "Khởi động lại");
  const state = join(restartRoot, "User state");
  const workspaceState = join(state, "tigr-files", "workspaces");
  await mkdir(workspaceState, {recursive: true});
  const first = await mkdtemp(join(workspaceState, "first-"));
  const second = await mkdtemp(join(workspaceState, "second-"));
  const environment = {...process.env, LOCALAPPDATA: state, XDG_STATE_HOME: state};
  const sample = "restart-live.txt";
  const deleted = "restart-deleted.txt";
  const replacement = "restart-new.txt";
  await writeFile(join(restartRoot, sample), "kept");
  await writeFile(join(restartRoot, deleted), "deleted after exit");
  const withCache = async (args) => {
    const {stdout} = await exec(binary, args, {...options, env: environment});
    return stdout.trim().split(/\r?\n/);
  };
  async function waitFor(condition, description) {
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      if (await condition()) return;
      await pause(45);
    }
    assert.fail("Timed out waiting for " + description);
  }
  async function session(directory, check) {
    const worker = spawn(binary, ["--search-index-session", restartRoot, directory, "0"], {windowsHide: true, env: environment});
    const exited = new Promise(ok => worker.once("close", ok));
    let output = "";
    worker.stdout.on("data", chunk => output += chunk);
    const lines = () => output.split(/\r?\n/).slice(0, -1);
    try {
      await check(lines);
    } finally {
      if (worker.exitCode === null) worker.kill();
      await exited;
    }
  }
  const savedQuery = (needle, places = []) => withCache(["--search-index-query", restartRoot, second, "saved", needle, ...places]);
  await session(first, async (lines) => {
    await waitFor(() => lines().includes("ready"), "first index");
    assert(!lines().includes("cached"));
    await waitFor(async () => (await readdir(workspaceState)).some(name => name.endsWith(".state.names")), "atomic cache publication");
    await writeFile(join(workspaceState, "state-event"), "ignore state changes");
    await pause(600);
    assert(!lines().includes("changed"), "Saving state must not schedule another build");
  });
  const snapshot = (await readdir(workspaceState)).find(name => name.endsWith(".state.names"));
  assert((await readFile(join(workspaceState, snapshot), "utf8")).startsWith("TIGR-NAMES-2|complete|0|"));
  await rename(join(restartRoot, deleted), join(restartRoot, replacement));
  assert.deepEqual(await savedQuery(deleted), ["complete", "0"]);
  assert.deepEqual(await savedQuery(replacement), ["complete", "0"]);
  assert.deepEqual(await savedQuery(sample, [root]), ["cache-miss"]);
  const [, , live] = await savedQuery(sample);
  assert.equal(Buffer.from(live.split("|")[3], "hex").toString(), sample);
  await session(second, async (lines) => {
    await waitFor(() => lines().includes("ready"), "refreshed index");
    assert.deepEqual(lines().slice(0, 2), ["cached", "ready"]);
    const [, , row] = await withCache(["--search-index-query", restartRoot, second, "0", replacement]);
    assert.equal(Buffer.from(row.split("|")[3], "hex").toString(), replacement);
    await writeFile(join(restartRoot, "watch-still-active.txt"), "change");
    await waitFor(() => lines().includes("changed"), "notification after rebuilding a saved index");
  });
  console.log("Saved indexes survive process restart, reject foreign scopes and revalidate names before the fresh scan.");

  const driveRoot = await mkdtemp(join(temporary, "saved-drive-"));
  const addedName = "machine-restart-hit.txt";
  const added = join(driveRoot, addedName);
  await writeFile(added, "persistent drive index");
  const driveArgs = ["--machine-scope", driveRoot];
  assert.deepEqual(await withCache(["--search-index-refresh", restartRoot, first, "1", ...driveArgs]), ["ready"]);
  const [, , driveHit] = await withCache(["--search-index-query", restartRoot, second, "saved", addedName, ...driveArgs]);
  assert.equal(Buffer.from(driveHit.split("|")[3], "hex").toString(), addedName);
  assert.deepEqual(await withCache(["--search-index-query", restartRoot, second, "saved", addedName, "--machine-scope"]), ["cache-miss"]);
  assert.deepEqual(await withCache(["--search-index-session", restartRoot, second, "1", ...driveArgs]), ["cached", "ready"]);
  await rename(added, join(driveRoot, "machine-restart-renamed.txt"));
  assert.deepEqual(await withCache(["--search-index-query", restartRoot, second, "saved", addedName, ...driveArgs]), ["complete", "0"]);
  console.log("Saved drive blocks are reused only for the same scope and stale paths are revalidated.");
}
