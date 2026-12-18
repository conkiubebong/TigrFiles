import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import assert from "node:assert/strict";
import { mkdir, mkdtemp } from "node:fs/promises";

const windows = process.platform === "win32";
const binary = process.env.TIGR_BROWSER_BIN || (windows ? "./out/browser.exe" : "./out/browser");
const state = await mkdtemp(join(tmpdir(), "tigr-web-test-"));
const child = spawn(binary, ["out/fixture"], {windowsHide: true, stdio: ["pipe", "pipe", "pipe"], env: {...process.env, TIGR_FILES_LANGUAGE: "", LOCALAPPDATA: state, XDG_STATE_HOME: state}});
const closed = once(child, "close");
let output = "";
child.stdout.on("data", (data) => { output += data; });
child.stderr.on("data", (data) => { output += data; });

async function sessionUrl() {
  for (let i = 0; i < 180; ++i) {
    const found = output.match(/http:\/\/127\.0\.0\.1:\d+\/#[a-f0-9]{32,64}/i);
    if (found) return new URL(found[0]);
    if (child.exitCode !== null) break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("Server did not start. " + output);
}
function hex(value) {
  return Buffer.from(value).toString("hex");
}

try {
  const url = await sessionUrl();
  const headers = {"X-Browser-Key": url.hash.slice(1)};
  const api = (route, path = "", member = "") => fetch(url.origin + "/api/" + route, {
    headers: {...headers, "X-Browser-Path": hex(path), "X-Browser-Member": hex(member)},
    signal: AbortSignal.timeout(6000)
  });

  assert.equal((await fetch(url.origin + "/api/root")).status, 403);
  assert.equal((await api("list", "../")).status, 400);
  const config = await (await api("root")).json();
  assert.match(config.root, /fixture$/);
  const root = await (await api("list")).json();
  assert(root.entries.some((row) => row.name === "Tài liệu" && row.kind === "folder"), JSON.stringify(root));
  const folder = await (await api("list", "Tài liệu")).json();
  assert(folder.entries.some((row) => row.name === "đọc tôi.txt"));
  assert.equal(await (await api("preview", "Tài liệu/đọc tôi.txt")).text(), "Xin chào từ Tigr.");
  const zip = await (await api("zip", "sample.zip")).json();
  assert(zip.entries.some((row) => row.name === "Ghi chú" && row.kind === "zip-folder"), JSON.stringify(zip));
  const zippedFolder = await (await api("zip", "sample.zip", "Ghi chú")).json();
  assert(zippedFolder.entries.some((row) => row.name === "hướng dẫn.txt"));
  assert.match(await (await api("preview", "sample.zip", "Ghi chú/hướng dẫn.txt")).text(), /ZIP/);
  const page = await fetch(url.origin);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Tigr Files/);
  assert.equal((await fetch(url.origin + "/app.js")).status, 200);
  assert.equal((await fetch(url.origin + "/icon.png")).headers.get("content-type"), "image/png");
  console.log("API smoke passed on " + (windows ? "Windows" : "Debian"));

  if (process.env.PLAYWRIGHT_PATH) {
    const { chromium } = await import(process.env.PLAYWRIGHT_PATH);
    const browser = await chromium.launch({executablePath: process.env.CHROME_PATH, headless: true});
    try {
      const tab = await browser.newPage({viewport: {width: 1280, height: 820}});
      const errors = [];
      tab.on("pageerror", (error) => errors.push(error.message));
      await tab.goto(url.href);
      await tab.getByRole("button", {name: "New tab", exact: true}).waitFor();
      assert.equal(await tab.locator("html").getAttribute("lang"), "en");
      await tab.getByRole("combobox", {name: "Language"}).selectOption("vi");
      await tab.getByRole("button", {name: "Tab mới", exact: true}).waitFor();
      assert.equal((await (await api("root")).json()).language, "vi");
      await tab.reload();
      await tab.getByRole("button", {name: "Bung Tài liệu", exact: true}).click();
      assert.equal(await tab.locator("html").getAttribute("lang"), "vi");
      assert.equal(await tab.locator(".file-row").first().evaluate((row) => row.getBoundingClientRect().height), 32);
      await tab.getByRole("button", {name: "đọc tôi.txt", exact: false}).click();
      await tab.getByText("Xin chào từ Tigr.", {exact: true}).waitFor();
      await tab.getByRole("button", {name: "Tab mới", exact: true}).click();
      assert.equal(await tab.getByRole("tab").count(), 2);
      await tab.getByRole("button", {name: "Tài liệu", exact: false}).filter({hasText:"Tài liệu"}).dblclick();
      await tab.getByRole("heading", {name: "Tài liệu", exact: true}).waitFor();
      await tab.getByRole("tab", {name:"fixture", exact: true}).click();
      await tab.getByRole("button", {name: "Thu gọn Tài liệu", exact: true}).click();
      await tab.getByRole("button", {name: "Bung sample.zip", exact: true}).click();
      await tab.getByRole("button", {name: "Bung Ghi chú", exact: true}).click();
      await tab.getByRole("button", {name: "hướng dẫn.txt", exact: false}).click();
      await tab.getByText(/Nội dung trong ZIP/).waitFor();
      await mkdir("out/screenshots", {recursive: true});
      await tab.screenshot({path: "out/screenshots/" + (windows ? "windows" : "debian") + ".png"});
      await tab.setViewportSize({width: 390, height: 844});
      assert.equal(await tab.evaluate(() => document.documentElement.scrollWidth), 390);
      await tab.screenshot({path: "out/screenshots/mobile.png", fullPage: true});
      assert.deepEqual(errors, []);
      console.log("Chromium interaction smoke passed");
    } finally { await browser.close(); }
  }
} finally {
  if (child.exitCode === null) child.kill();
  await closed;
}
