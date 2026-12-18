import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {mkdir, mkdtemp, readdir, readFile, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {promisify} from "node:util";

const binary = process.env.TIGR_NATIVE_BIN;
assert(binary, "Set TIGR_NATIVE_BIN to the native launcher");
const temporary = await mkdtemp(resolve("out/launch-"));
const root = join(temporary, "Tệp thử");
const folder = "zzz Thư mục có dấu";
const file = "zzz Báo cáo.txt";
const fixture = join(root, folder);
const state = join(temporary, "state");
const capture = join(temporary, "session.txt");
await mkdir(fixture, {recursive: true});
await writeFile(join(root, file), "Nội dung thử.");
for (let i = 0; i < 48; i++) {
    await mkdir(join(root, "folder-" + i));
}
const exec = promisify(execFile);
const linux = process.platform === "linux";

async function launch(args, records) {
    const inputs = [...args, "--smoke-reveal", state, capture];
    const options = {cwd: root, windowsHide: true, timeout: 60000};
    const {stdout, stderr} = linux
        ? await exec("xvfb-run", ["-a", binary, ...inputs], options)
        : await exec(binary, inputs, options);
    assert.match(stdout, /DaoMaiUI native launch passed/, stdout + stderr);
    const session = await readFile(capture, "utf8");
    assert.equal(session.split("\n").filter(row => row.startsWith("tab|")).length, records);
}

await launch([root + (linux ? "/." : "\\.")], 1);
const [sessionFile] = await readdir(state);
const statePath = join(state, sessionFile);
const [header] = (await readFile(statePath, "utf8")).split("\n");
const savedFolder = "tab|2|" + Buffer.from(folder).toString("hex") + "|none||0|0";
await writeFile(statePath, [
    header, "layout|0|184|305|sp", savedFolder, "order||0|0|2", ""
].join("\n"));
await launch([file], 2);
assert((await readFile(capture, "utf8")).includes(savedFolder), "The original folder tab was restored");
await launch(["--select", "--", fixture], 2);
const literal = "--version";
await writeFile(join(root, literal), "Tệp có tên giống cờ dòng lệnh.");
await launch(["--", literal], 2);
if (linux) {
    const badName = join(root, "special");
    await exec("mkfifo", [badName]);
    const {stdout} = await exec(binary, [badName]);
    assert.match(stdout, /Choose an existing file or folder/);
}
console.log("Native launch opened folders and revealed off-screen file and folder rows.");
