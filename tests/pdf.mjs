import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {copyFile, mkdtemp, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {promisify} from "node:util";
import {crc32} from "node:zlib";

const exec = promisify(execFile);
const linux = process.platform === "linux";
const binary = process.env.TIGR_NATIVE_BIN;
assert(binary, "Set TIGR_NATIVE_BIN to the native desktop launcher");
const local = await mkdtemp(resolve("out/pdf-fixture-"));

function sampleDocument() {
  const pages = [
    [240, 320, "0 1 1", "WORKSPACE REPORT", "December 2026", "Project summary"],
    [320, 240, "1 0 1", "SEARCH AND PREVIEW", "Release notes", "Files and folders"],
    [256, 256, "1 1 0", "VERIFICATION", "Portable build", "Windows and Debian"]
  ];
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 3 /Kids [4 0 R 6 0 R 8 0 R] >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"
  ];
  for (const [width, height, color, title, subtitle, body] of pages) {
    const content = [
      `${color} rg 0 ${height - 5} ${width} 5 re f`,
      `0.11 0.12 0.24 rg BT /F1 16 Tf 18 ${height - 44} Td (${title}) Tj ET`,
      `0.3 0.32 0.47 rg BT /F1 11 Tf 18 ${height - 63} Td (${subtitle}) Tj ET`,
      `0.91 0.9 0.98 rg 18 ${height - 145} ${width - 36} 57 re f`,
      `0.25 0.19 0.46 rg BT /F1 12 Tf 29 ${height - 110} Td (${body}) Tj ET`,
      `0.72 0.71 0.84 rg 29 ${height - 127} ${width - 82} 3 re f`,
      `0.84 0.84 0.91 rg 18 46 ${width - 36} 1 re f`,
      "0.29 0.31 0.43 rg BT /F1 9 Tf 18 28 Td (Tigr Files) Tj ET"
    ].join("\n");
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objects.length + 2} 0 R >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  }
  let text = "%PDF-1.4\n";
  const offsets = [];
  for (const [i, object] of objects.entries()) {
    offsets.push(text.length);
    text += `${i + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = text.length;
  text += `xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) text += String(offset).padStart(10, "0") + " 00000 n \n";
  return text + `trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
}

function storedZip(name, body) {
  const filename = Buffer.from(name);
  const data = Buffer.from(body);
  const localHeader = Buffer.alloc(30);
  const central = Buffer.alloc(46);
  const end = Buffer.alloc(22);
  localHeader.writeUInt32LE(0x04034b50);
  central.writeUInt32LE(0x02014b50);
  end.writeUInt32LE(0x06054b50);
  central.writeUInt16LE(20, 4);
  for (const [header, offset] of [[localHeader, 4], [central, 6]]) {
    header.writeUInt16LE(20, offset);
    header.writeUInt16LE(0x800, offset + 2);
    header.writeUInt32LE(crc32(data), offset + 10);
    header.writeUInt32LE(data.length, offset + 14);
    header.writeUInt32LE(data.length, offset + 18);
    header.writeUInt16LE(filename.length, offset + 22);
  }
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + filename.length, 12);
  end.writeUInt32LE(localHeader.length + filename.length + data.length, 16);
  return Buffer.concat([localHeader, filename, data, central, filename, end]);
}

const sample = sampleDocument();
await writeFile(join(local, "Báo cáo.pdf"), sample);
await writeFile(join(local, "Báo cáo.pdf.zip"), storedZip("Báo cáo.pdf", sample));
await writeFile(join(local, "PDF lỗi.pdf"), "%PDF- broken");
await copyFile("tests/fixtures/media/locked.pdf", join(local, "PDF khóa.pdf"));
await writeFile(join(local, "oversized.pdf"), Buffer.alloc(8 * 1024 * 1024 + 1));
const options = {windowsHide: true, encoding: "buffer", timeout: 45000, maxBuffer: 8 * 1024 * 1024};
const root = local;
const native = (args, gui = false) => linux && gui
  ? exec("xvfb-run", ["-a", binary, ...args], options)
  : exec(binary, args, options);

const preview = async (name, page, mode = "preview", member = "", edge) => {
  const args = ["--preview-worker", root, name, member, mode, String(page)];
  if (edge !== undefined) args.push(String(edge));
  const {stdout, stderr} = await native(args);
  assert.equal(stderr.length, 0, stderr.toString());
  return stdout;
};
function checkImage(packet, width, height, color, pages = 3) {
  const header = pages ? 9 : 5;
  assert.equal(packet[0], pages ? 3 : 2, packet.subarray(5, 120).toString());
  assert.equal(packet.readUInt16LE(1), width);
  assert.equal(packet.readUInt16LE(3), height);
  if (pages) assert.equal(packet.readUInt32LE(5), pages);
  assert.equal(packet.length, header + width * height * 4);
  assert.deepEqual([...packet.subarray(header + 8, header + 12)], color);
}

checkImage(await preview("Báo cáo.pdf", 0), 384, 512, [255, 255, 0, 255]);
checkImage(await preview("Báo cáo.pdf", 1), 512, 384, [255, 0, 255, 255]);
checkImage(await preview("Báo cáo.pdf", 2), 512, 512, [0, 255, 255, 255]);
checkImage(await preview("Báo cáo.pdf", 0, "thumb"), 72, 96, [255, 255, 0, 255], 0);
checkImage(await preview("Báo cáo.pdf", 0, "preview", "", 768), 576, 768, [255, 255, 0, 255]);
checkImage(await preview("Báo cáo.pdf.zip", 2, "preview", "Báo cáo.pdf", 1280), 1280, 1280, [0, 255, 255, 255]);
checkImage(await preview("Báo cáo.pdf", 0, "thumb", "", 1280), 72, 96, [255, 255, 0, 255], 0);
assert.match((await preview("Báo cáo.pdf", 0, "preview", "", 1281)).subarray(5).toString(), /Không thể đọc/);
for (const name of ["PDF lỗi.pdf", "oversized.pdf"]) {
  assert.equal((await preview(name, 0, "thumb")).length, 0);
  assert.match((await preview(name, 0)).subarray(5).toString(), /Không thể đọc/);
}
assert.match((await preview("PDF khóa.pdf", 0)).subarray(5).toString(), /mật khẩu/);
assert.match((await preview("Báo cáo.pdf", 3)).subarray(5).toString(), /Không thể đọc/);
checkImage(await preview("Báo cáo.pdf.zip", 2, "preview", "Báo cáo.pdf"), 512, 512, [0, 255, 255, 255]);

const replay = await native([root, "--smoke-pdf", root + "/pdf"], true);
assert.match(replay.stdout.toString(), /PDF pages, zoom, pan, fit and selection reset passed/, replay.stderr.toString());
console.log((linux ? "Debian" : "Windows") + ": PDF page pixels, bounded zoom, thumbnails, ZIP, locked and malformed inputs, and GUI replay passed.");
console.log("Framebuffer captures: " + local);
