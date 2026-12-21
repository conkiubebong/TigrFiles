import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {appendFile, mkdtemp, rename, rm, truncate, unlink, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join, resolve} from "node:path";
import {createInterface} from "node:readline";
import {setTimeout as pause} from "node:timers/promises";

assert(process.env.TIGR_NATIVE_BIN && process.env.TIGR_LARGE_CATALOG_ROOT, "Set the native binary and the 100000-entry fixture");
const binary = resolve(process.env.TIGR_NATIVE_BIN);
const root = resolve(process.env.TIGR_LARGE_CATALOG_ROOT);

async function worker(check) {
  const control = await mkdtemp(join(tmpdir(), ".tigr-files-pages-"));
  const process = spawn(binary, ["--folder-pages", root, "", control], {windowsHide: true});
  const closed = new Promise(ok => process.once("close", ok));
  const timeLimit = setTimeout(() => process.kill(), 45000);
  let stderr = "";
  process.stderr.on("data", chunk => stderr += chunk);
  const lines = createInterface({input: process.stdout})[Symbol.asyncIterator]();
  async function page() {
    const started = performance.now();
    const {value: header} = await lines.next();
    assert(header, stderr || "Folder worker closed unexpectedly");
    const records = [];
    while (true) {
      const {value} = await lines.next();
      assert(value, stderr || "Incomplete page");
      if (value === "@0" || value === "@1") {
        return {header, records, retained: value === "@1", milliseconds: Math.round(performance.now() - started)};
      }
      records.push(value);
    }
  }
  try {
    await check(page, () => writeFile(join(control, "next"), ""));
  } finally {
    clearTimeout(timeLimit);
    if (process.exitCode === null && process.signalCode === null) process.kill();
    await closed;
    await rm(control, {recursive: true, force: true});
  }
}

await worker(async (page, more) => {
  const seen = new Set();
  const timings = [];
  for (const length of [32000, 32000, 32000, 4000]) {
    if (timings.length) await more();
    const result = await page();
    assert.match(result.header, /^listing\|/);
    assert.equal(result.records.length, length);
    assert.equal(result.retained, length === 32000);
    for (const record of result.records) {
      const name = Buffer.from(record.split("|")[3], "hex").toString();
      assert(!seen.has(name), name);
      seen.add(name);
    }
    timings.push(result.milliseconds);
  }
  assert.equal(seen.size, 100000);
  assert(seen.has("unique-054321.txt"));
  console.log("One watched catalog served four pages in milliseconds", timings);
});

const late = join(root, "row-089999.txt");
const temporary = join(root, "@page-change-089999.txt");
for (const mutation of [
  [() => writeFile(temporary, "added", {flag: "wx"}), () => unlink(temporary)],
  [() => rename(late, temporary), () => rename(temporary, late)],
  [() => unlink(late), () => writeFile(late, "", {flag: "wx"})],
  [() => appendFile(late, "metadata only"), () => truncate(late, 0)],
]) {
  await worker(async (page, more) => {
    const initial = await page();
    assert(initial.retained);
    assert.equal(initial.records.length, 32000);
    await mutation[0]();
    try {
      await pause(150);
      await more();
      const again = await page();
      assert.equal(again.header, "changed");
      assert.deepEqual(again.records, []);
      assert(!again.retained);
    } finally {
      await mutation[1]();
    }
  });
}
console.log("Addition, rename, deletion and an in-place write invalidate a retained catalog.");
