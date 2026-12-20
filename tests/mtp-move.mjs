import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {access, mkdir, mkdtemp, readFile, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {promisify} from "node:util";

const exec = promisify(execFile);
const binary = process.env.TIGR_NATIVE_BIN;
assert(binary, "Set TIGR_NATIVE_BIN to the packaged Linux executable");
const scratch = await mkdtemp(join(tmpdir(), "tigr-mtp-move-"));
try {
  const provider = fileURLToPath(new URL("./mtp-move-provider.c", import.meta.url));
  await exec("cc", ["-shared", "-fPIC", "-Wall", "-Wextra", "-Werror", provider, "-o", join(scratch,"libgio-2.0.so.0")]);
  const storage = join(scratch,"gvfs","mtp:tigr-qa","Internal storage");
  const source = join(storage,"Điểm nguồn"), destination = join(storage,"Điểm đích");
  const other = join(scratch,"gvfs","mtp:tigr-qa","External storage");
  await Promise.all([source,destination,other].map(path => mkdir(path,{recursive:true})));

  async function operation(verb, item, folder, name, policy, behavior, root = source) {
    const env = {...process.env, XDG_RUNTIME_DIR:scratch, TIGR_FILES_LANGUAGE:"en", TIGR_MTP_TEST_BEHAVIOR:behavior,
      LD_LIBRARY_PATH:[scratch,process.env.LD_LIBRARY_PATH].filter(Boolean).join(":")};
    if (verb === "rename") env.TIGR_MTP_TEST_RENAME = "1";
    const {stdout} = await exec(binary,["--file-op-transfer",root,verb,item,folder,name,policy,"standard"],{env,timeout:8000});
    const [state,path,message,guard] = stdout.split(/\r?\n/);
    assert.equal(guard,"","An MTP operation must not advertise a local filesystem undo");
    return {state,path:Buffer.from(path,"hex").toString(),message:Buffer.from(message,"hex").toString()};
  }

  function move(item, folder, policy = "stop", behavior = "") {
    return operation("move",item,"absolute:"+folder,"",policy,behavior);
  }

  function rename(item, name, policy = "stop", behavior = "", root = source) {
    return operation("rename",item,"",name,policy,behavior,root);
  }

  const file = "Tệp.txt";
  await writeFile(join(source,file),"original");
  assert.equal((await move(file,source)).state,"unchanged");
  const outside = await move(file,other);
  assert.equal(outside.state,"error");
  assert.match(outside.message,/same MTP storage/);
  assert.equal((await move(file,scratch)).state,"error");
  await writeFile(join(destination,file),"destination");
  assert.equal((await move(file,destination)).state,"conflict");
  assert.equal((await move(file,destination,"keep")).state,"error");
  assert.equal(await readFile(join(destination,file),"utf8"),"destination");
  await rm(join(destination,file));
  assert.equal((await move(file,destination,"stop","occupied-in-provider")).state,"conflict");
  assert.match((await move(file,destination,"stop","unsupported")).message,/does not support direct moves/);
  assert.equal((await move(file,destination,"stop","false-success")).state,"partial");
  assert.equal(await readFile(join(source,file),"utf8"),"original");
  await assert.rejects(access(join(destination,file)),{code:"ENOENT"});
  assert.deepEqual(await move(file,destination),{state:"done",path:join(destination,file),message:""});
  assert.equal(await readFile(join(destination,file),"utf8"),"original");
  await assert.rejects(access(join(source,file)),{code:"ENOENT"});

  const tree = "Thư mục";
  await mkdir(join(source,tree));
  await writeFile(join(source,tree,file),"nested");
  assert.equal((await move(tree,destination)).state,"done");
  assert.equal(await readFile(join(destination,tree,file),"utf8"),"nested");
  await assert.rejects(access(join(source,tree)),{code:"ENOENT"});

  const renamed = "Tệp mới.txt", folder = "Thư mục mới";
  await writeFile(join(source,file),"original");
  assert.equal((await rename(file,file,"stop","require-preflight")).state,"unchanged");
  assert.equal((await rename(file,"../outside")).state,"error");
  assert.equal((await rename("Internal storage","Renamed storage","stop","require-preflight",join(storage,".."))).state,"error");
  await writeFile(join(source,renamed),"destination");
  assert.equal((await rename(file,renamed,"stop","require-preflight")).state,"conflict");
  assert.equal(await readFile(join(source,renamed),"utf8"),"destination");
  assert.equal(await readFile(join(source,file),"utf8"),"original");
  const alternate = join(source,"Tệp mới (2).txt");
  assert.deepEqual(await rename(file,renamed,"keep"),{state:"done",path:alternate,message:""});
  assert.equal(await readFile(alternate,"utf8"),"original");
  assert.equal(await readFile(join(source,renamed),"utf8"),"destination");
  await assert.rejects(access(join(source,file)),{code:"ENOENT"});
  await rm(join(source,renamed));
  await writeFile(join(source,file),"original");
  assert.equal((await rename(file,renamed,"stop","occupied-in-provider")).state,"conflict");
  assert.match((await rename(file,renamed,"stop","unsupported")).message,/does not support direct renaming/);
  assert.equal((await rename(file,renamed,"stop","false-success")).state,"partial");
  assert.equal(await readFile(join(source,file),"utf8"),"original");
  await assert.rejects(access(join(source,renamed)),{code:"ENOENT"});
  assert.equal((await rename(file,renamed,"stop","wrong-result")).state,"partial");
  assert.equal(await readFile(join(source,renamed),"utf8"),"original");
  await assert.rejects(access(join(source,file)),{code:"ENOENT"});
  await mkdir(join(source,tree));
  await writeFile(join(source,tree,file),"nested");
  assert.deepEqual(await rename(tree,folder),{state:"done",path:join(source,folder),message:""});
  assert.equal(await readFile(join(source,folder,file),"utf8"),"nested");
  await assert.rejects(access(join(source,tree)),{code:"ENOENT"});
  console.log("PASS MTP provider moves, renames, and conflicts with the packaged worker.");
} finally {
  await rm(scratch,{recursive:true,force:true});
}
