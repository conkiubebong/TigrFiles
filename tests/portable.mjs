import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {mkdir, mkdtemp, readFile, readdir, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename, dirname, join} from "node:path";
import {randomUUID} from "node:crypto";

const exec = promisify(execFile);
const binary = process.env.TIGR_NATIVE_BIN;
const match = process.env.TIGR_PORTABLE_MATCH;
assert(binary, "Set TIGR_NATIVE_BIN to the packaged executable");

async function worker(operation, ...args) {
  const {stdout} = await exec(binary, ["--portable-worker", operation, ...args],
    {windowsHide: true, timeout: 22000, env: {...process.env, TIGR_FILES_LANGUAGE: "en"}});
  const [header, ...lines] = stdout.trimEnd().split(/\r?\n/);
  if (header === "error") return {error: Buffer.from(lines[0], "hex").toString("utf8")};
  const [state, next] = header.split("|");
  if (state === "mount") return {path: Buffer.from(lines[0], "hex").toString("utf8")};
  assert.equal(state, "rows");
  return {
    next: Number(next),
    rows: lines.map(line => {
      const [kind, id, name, size] = line.split("|");
      return {kind, id: Buffer.from(id, "hex").toString("utf8"),
        name: Buffer.from(name, "hex").toString("utf8"), size: size ? Number(size) : -1};
    })
  };
}

const devices = await worker("devices");
assert(!devices.error, devices.error);
assert(devices.rows.every(row => row.kind === "device" && row.id && row.name));
const rejectedUpload = await worker("upload", "unopened-device", "unopened-folder", "relative.txt", "stop");
assert(rejectedUpload.error, "A relative local source was accepted");
if (process.platform === "win32") {
  assert.equal(rejectedUpload.error, "Choose an absolute path to a local file or folder.");
  const invalidFolder = await worker("mkdir", "unopened-device", "unopened-folder", "../outside", "stop");
  assert.equal(invalidFolder.error, "The destination name is too long or contains invalid characters.");
  const invalidExport = await worker("save-tree", "unopened-device", "unopened-folder", ".", "valid", "-1", "stop");
  assert.equal(invalidExport.error, "Choose an absolute destination and a valid filename.");
}
if (match) {
  const device = devices.rows.find(row => row.name.toLowerCase().includes(match.toLowerCase()));
  assert(device, "The requested portable device was not listed");
  if (process.platform === "win32") {
    const root = await worker("folder", device.id, "", "0");
    assert(!root.error, root.error);
    assert(root.rows.length && root.rows.every(row => row.kind === "folder"));
    const storage = await worker("folder", device.id, root.rows[0].id, "0");
    assert(!storage.error, storage.error);
    assert(storage.rows.every(row => ["folder", "file"].includes(row.kind)));
    console.log("WPD device, storage and nested metadata passed without reading file contents");
  } else {
    const result = await worker("mount", device.id);
    assert(!result.error, result.error);
    assert(result.path.startsWith("/"));
    console.log("MTP volume became a filesystem path through GVfs");
    const fixture = process.env.TIGR_MTP_FIXTURE;
    if (fixture) {
      assert.equal(device.name, "Tigr MTP QA", "Transfer checks require the emulated test device");
      const source = join(result.path, "Card Storage", "Tigr test space");
      const name = basename(fixture);
      const expected = await readFile(fixture);
      assert(expected.length > 0, "The published copy must contain nonempty data");
      const local = await mkdtemp(join(tmpdir(), "tigr-mtp-copy-"));
      async function operate(root, verb, item, destination, name, policy = "stop") {
        const entry = verb === "move" || verb === "rename" ? "--file-op-transfer" : "--file-op-framed";
        const {stdout} = await exec(binary, [entry, root, verb, item, destination, name, policy],
          {env: {...process.env, TIGR_FILES_LANGUAGE: "en"}, timeout: 25000});
        const [state, path, message] = stdout.split(/\r?\n/);
        return {state, path: Buffer.from(path, "hex").toString(), message: Buffer.from(message, "hex").toString()};
      }
      try {
        const downloaded = await operate(source, "copy", name, "absolute:" + local, "");
        assert.equal(downloaded.state, "done", downloaded.message);
        assert.deepEqual(await readFile(downloaded.path), expected);
        const folder = "Tigr MTP " + randomUUID();
        const created = await operate(source, "mkdir", "", "", folder);
        assert.equal(created.state, "done", created.message);
        assert.equal((await operate(source, "mkdir", "", "", folder)).state, "conflict");
        const remote = join(dirname(fixture), folder);
        const uploadName = "Tệp tải lên.txt";
        const first = Buffer.from("First upload\n");
        const second = Buffer.from("Different bytes for Keep both\n");
        await writeFile(join(local, uploadName), first);
        assert.equal((await operate(local, "copy", uploadName, "absolute:" + created.path, "")).state, "done");
        await writeFile(join(local, uploadName), second);
        assert.equal((await operate(local, "copy", uploadName, "absolute:" + created.path, "")).state, "conflict");
        const alternate = await operate(local, "copy", uploadName, "absolute:" + created.path, "", "keep");
        assert.equal(alternate.state, "done", alternate.message);
        assert.equal(basename(alternate.path), "Tệp tải lên (2).txt");
        assert.deepEqual(await readFile(join(remote, uploadName)), first);
        assert.deepEqual(await readFile(join(remote, basename(alternate.path))), second);
        const treeName = "Cây thư mục.v1";
        const tree = join(local, treeName);
        const nested = "Tài liệu";
        const empty = "Thư mục rỗng";
        await mkdir(join(tree, nested, empty), {recursive: true});
        await writeFile(join(tree, "Gốc.txt"), first);
        await writeFile(join(tree, nested, "Bản ghi.txt"), second);
        await writeFile(join(tree, nested, "Tệp rỗng.txt"), "");
        const uploadedTree = await operate(local, "copy", treeName, "absolute:" + created.path, "");
        assert.equal(uploadedTree.state, "done", uploadedTree.message);
        assert.equal((await operate(local, "copy", treeName, "absolute:" + created.path, "")).state, "conflict");
        const alternateTree = await operate(local, "copy", treeName, "absolute:" + created.path, "", "keep");
        assert.equal(alternateTree.state, "done", alternateTree.message);
        assert.equal(basename(alternateTree.path), treeName + " (2)");
        for (const target of [join(remote, treeName), join(remote, basename(alternateTree.path))]) {
          assert.deepEqual(await readFile(join(target, "Gốc.txt")), first);
          assert.deepEqual(await readFile(join(target, nested, "Bản ghi.txt")), second);
          assert.deepEqual(await readFile(join(target, nested, "Tệp rỗng.txt")), Buffer.alloc(0));
          assert.deepEqual(await readdir(join(target, nested, empty)), []);
        }
        const roundTrip = join(local, "returned tree");
        await mkdir(roundTrip);
        const exportedTree = await operate(created.path, "copy", treeName, "absolute:" + roundTrip, "");
        assert.equal(exportedTree.state, "done", exportedTree.message);
        assert.deepEqual(await readFile(join(exportedTree.path, nested, "Bản ghi.txt")), second);
        assert.deepEqual(await readFile(join(exportedTree.path, nested, "Tệp rỗng.txt")), Buffer.alloc(0));
        assert.deepEqual(await readdir(join(exportedTree.path, nested, empty)), []);
        await mkdir(join(local, "Invalid tree"));
        await writeFile(join(local, "Invalid tree", "invalid:name"), first);
        const invalidTree = await operate(local, "copy", "Invalid tree", "absolute:" + created.path, "");
        assert.equal(invalidTree.state, "error");
        assert(!(await readdir(remote)).includes("Invalid tree"));
        assert.deepEqual(await readFile(join(tree, nested, "Bản ghi.txt")), second);
        assert.equal((await operate(created.path,"rename",uploadName,"",basename(alternate.path))).state,"conflict");
        const renameFile = "Tệp sau đổi tên.txt";
        const renamed = await operate(created.path,"rename",basename(alternate.path),"",renameFile);
        const expectedRename = process.env.TIGR_MTP_EXPECT_RENAME;
        if (expectedRename) assert.equal(renamed.state,expectedRename,renamed.message);
        if (renamed.state === "done") {
          assert.deepEqual(await readFile(join(remote,renameFile)),second);
          assert(!(await readdir(remote)).includes(basename(alternate.path)));
          const renamedCopy = await operate(created.path,"copy",renameFile,"absolute:"+roundTrip,"");
          assert.equal(renamedCopy.state,"done",renamedCopy.message);
          assert.deepEqual(await readFile(renamedCopy.path),second);
          const renameTree = "Cây sau đổi tên";
          const renamedTree = await operate(created.path,"rename",basename(alternateTree.path),"",renameTree);
          assert.equal(renamedTree.state,"done",renamedTree.message);
          assert(!(await readdir(remote)).includes(basename(alternateTree.path)));
          assert.deepEqual(await readFile(join(remote,renameTree,nested,"Bản ghi.txt")),second);
        } else {
          assert.equal(renamed.state,"error",renamed.message);
          assert.deepEqual(await readFile(join(remote,basename(alternate.path))),second);
          assert(!(await readdir(remote)).includes(renameFile));
        }
        assert.deepEqual(await readFile(join(remote,uploadName)),first);
        assert.deepEqual(await readFile(fixture), expected);
        console.log(`MTP USB provider rename ${renamed.state === "done" ? "succeeded" : "returned an error and preserved source data"}`);
        const moveFolder = await operate(created.path, "mkdir", "", "", "Move target");
        assert.equal(moveFolder.state, "done", moveFolder.message);
        const moved = await operate(created.path, "move", uploadName, "absolute:" + moveFolder.path, "");
        const expectedMove = process.env.TIGR_MTP_EXPECT_MOVE;
        if (expectedMove) assert.equal(moved.state, expectedMove, moved.message);
        if (moved.state === "done") {
          assert.deepEqual(await readFile(join(remote,"Move target",uploadName)), first);
          assert(!(await readdir(remote)).includes(uploadName));
          const downloadedMove = await operate(moveFolder.path,"copy",uploadName,"absolute:"+roundTrip,"");
          assert.equal(downloadedMove.state,"done",downloadedMove.message);
          assert.deepEqual(await readFile(downloadedMove.path),first);

          const secondUpload = await operate(local,"copy",uploadName,"absolute:"+created.path,"");
          assert.equal(secondUpload.state,"done",secondUpload.message);
          const collision = await operate(created.path,"move",uploadName,"absolute:"+moveFolder.path,"");
          assert.equal(collision.state,"conflict",collision.message);
          assert.deepEqual(await readFile(join(remote,uploadName)),second);
          assert.deepEqual(await readFile(join(remote,"Move target",uploadName)),first);

          const movedTree = await operate(created.path,"move",treeName,"absolute:"+moveFolder.path,"");
          assert.equal(movedTree.state,"done",movedTree.message);
          assert(!(await readdir(remote)).includes(treeName));
          const newTree = join(remote,"Move target",treeName);
          assert.deepEqual(await readFile(join(newTree,nested,"Bản ghi.txt")),second);
          assert.deepEqual(await readdir(join(newTree,nested,empty)),[]);
        } else {
          assert.equal(moved.state, "error", moved.message);
          assert.match(moved.message, /does not support direct moves/);
          assert.deepEqual(await readFile(join(remote,uploadName)), first);
          assert.deepEqual(await readdir(join(remote,"Move target")), []);
        }
        console.log(`MTP USB provider direct move ${moved.state === "done" ? "succeeded" : "reported unsupported and preserved source data"}`);
        console.log("MTP verified file and tree uploads, empty entries, Keep both and name validation preserved fixture data");
      } finally {
        await rm(local, {recursive: true});
      }
    }
  }
} else {
  const missing = process.platform === "win32"
    ? await worker("folder", "missing-tigr-portable-provider", "", "0")
    : await worker("mount", "mtp://[usb:000,000]/");
  assert(missing.error, "A nonexistent device unexpectedly opened");
  console.log("Portable device enumeration and missing-device handling passed");
}
