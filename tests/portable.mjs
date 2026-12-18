import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {promisify} from "node:util";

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
  assert.equal(rejectedUpload.error, "Choose an absolute path to a local file.");
  const invalidFolder = await worker("mkdir", "unopened-device", "unopened-folder", "../outside", "stop");
  assert.equal(invalidFolder.error, "The destination name is too long or contains invalid characters.");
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
  }
} else {
  const missing = process.platform === "win32"
    ? await worker("folder", "missing-tigr-portable-provider", "", "0")
    : await worker("mount", "mtp://[usb:000,000]/");
  assert(missing.error, "A nonexistent device unexpectedly opened");
  console.log("Portable device enumeration and missing-device handling passed");
}
