import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {mkdir, mkdtemp, readFile, readdir, rename, stat, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {promisify} from "node:util";

const binary = resolve(process.argv[2] ?? process.env.TIGR_NATIVE_BIN);
const output = resolve(process.argv[3] ?? "out");
const lab = await mkdtemp(join(output,"trash-worker-"));
const root = join(lab,"workspace");
const data = join(lab,"data");
await mkdir(root);
await mkdir(data);
const options = {windowsHide:true, timeout:20000, env:{...process.env,XDG_DATA_HOME:data}};
const exec = promisify(execFile);
const run = async args => (await exec(binary,args,options)).stdout.replaceAll("\r\n","\n").split("\n");
const worker = (command,key="",original="") => run(["--shell-worker",root,key,command,original]);
const decode = value => Buffer.from(value,"hex").toString("utf8");
async function list() {
  const lines = await worker("trash-list");
  assert.equal(lines[0],"trash-list",decode(lines[1] ?? ""));
  return lines.slice(1).filter(Boolean).map(row=>row.split("|").map(decode));
}
const trash = name => run(["--file-op-framed",root,"trash",name,"","","ask"]);
const restore = row => worker("trash-restore",row[0],row[1]);
const match = (entries,path) => entries.find(row => row[1].toLowerCase() === path.toLowerCase());
const name = "Ảnh + 50% " + process.pid + ".txt";
const folder = "Thư mục " + process.pid;
const path = join(root,name);
const tree = join(root,folder);
await writeFile(path,"Bản trước khi chuyển");
await mkdir(tree);
await writeFile(join(tree,"ghi chú.txt"),"Tệp con còn nguyên");
assert.equal((await trash(name))[0],"done");
assert.equal((await trash(folder))[0],"done");
await assert.rejects(stat(path),{code:"ENOENT"});

const entries = await list();
const item = match(entries,path);
const directory = match(entries,tree);
assert(item && directory, "Fixture entries were absent from the system trash listing");
assert(item[2].length > 0);
await writeFile(path,"Nội dung mới");
const blocked = await restore(item);
assert.equal(blocked[0],"error");
assert.match(decode(blocked[1]),/Tên gốc đã được dùng/);
assert.equal(await readFile(path,"utf8"),"Nội dung mới");
assert(match(await list(),path));
await rename(path,join(root,"Giữ tệp mới.txt"));

assert.equal((await restore(item))[0],"trash-restored");
assert.equal((await restore(directory))[0],"trash-restored");
assert.equal(await readFile(path,"utf8"),"Bản trước khi chuyển");
assert.equal(await readFile(join(tree,"ghi chú.txt"),"utf8"),"Tệp con còn nguyên");
assert.equal((await restore(item))[0],"error");
assert.equal(match(await list(),path),undefined);
assert.equal(match(await list(),tree),undefined);
if (process.platform === "linux") {
  assert.deepEqual(await readdir(join(data,"Trash","files")),[]);
  assert.deepEqual(await readdir(join(data,"Trash","info")),[]);
}
console.log("System trash list, Unicode file and folder restore, conflict, stale item and cleanup passed.");
