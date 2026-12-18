import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {readFile, stat} from "node:fs/promises";
import {isAbsolute, join} from "node:path";
import {promisify} from "node:util";

const exec = promisify(execFile);
const binary = process.env.TIGR_NATIVE_BIN;
const server = process.env.TIGR_SMB_SERVER;
const share = process.env.TIGR_SMB_SHARE;
const marker = process.env.TIGR_SMB_MARKER;
const account = process.env.TIGR_SMB_TEST_USER;
const password = process.env.TIGR_SMB_TEST_PASSWORD;
assert(binary && server && share, "Set TIGR_NATIVE_BIN, TIGR_SMB_SERVER and TIGR_SMB_SHARE");

async function network(command, argument = "") {
  const running = exec(binary, ["--shell-worker", "", argument, command, account ? "credentials" : ""],
    {windowsHide: true, timeout: 20000});
  if (account) running.child.stdin.end(account + "\0\0" + password + "\0");
  const {stdout} = await running;
  const [kind, ...lines] = stdout.trimEnd().split(/\r?\n/);
  return {kind, rows: lines.map(line => line.split("|").map(field => Buffer.from(field, "hex").toString("utf8")))};
}

assert.equal((await network("network-shares", "user:password@server")).kind, "error");
const listing = await network("network-shares", server);
assert.equal(listing.kind, "network-shares", listing.rows.flat().join(" "));
assert(!listing.rows.some(([name]) => name.toUpperCase() === "IPC$"));
const selected = listing.rows.find(([name]) => name.toLowerCase() === share.toLowerCase());
assert(selected, "The configured disk share was missing");

const opened = await network("network-open", selected[1]);
assert.equal(opened.kind, "network-open", opened.rows.flat().join(" "));
const [path] = opened.rows[0];
assert(isAbsolute(path));
assert((await stat(path)).isDirectory());
if (marker) assert.equal(await readFile(join(path, marker), "utf8"), "Tigr SMB fixture\n");
console.log("SMB disk share enumeration, validated address and filesystem-backed open passed");
