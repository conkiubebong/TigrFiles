import * as zlib from "node:zlib";

export function fixtureCrc32(data) {
  if (zlib.crc32) return zlib.crc32(data);
  let checksum = 0xffffffff;
  for (const byte of data) {
    checksum ^= byte;
    for (let bit = 0; bit < 8; ++bit) {
      const polynomial = (checksum & 1) ? 0xedb88320 : 0;
      checksum = (checksum >>> 1) ^ polynomial;
    }
  }
  return (checksum ^ 0xffffffff) >>> 0;
}

export function singleEntryZip(name, body, {deflate = false, badCrc = false, size} = {}) {
  const filename = Buffer.from(name);
  const data = Buffer.from(body);
  const payload = deflate ? zlib.deflateRawSync(data) : data;
  const checksum = fixtureCrc32(data);
  const local = Buffer.alloc(30);
  const central = Buffer.alloc(46);
  const end = Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50);
  central.writeUInt32LE(0x02014b50);
  end.writeUInt32LE(0x06054b50);
  central.writeUInt16LE(20, 4);
  for (const [header, offset] of [[local, 4], [central, 6]]) {
    header.writeUInt16LE(20, offset);
    header.writeUInt16LE(0x800, offset + 2);
    header.writeUInt16LE(deflate ? 8 : 0, offset + 4);
    header.writeUInt32LE(badCrc ? (checksum ^ 1) >>> 0 : checksum, offset + 10);
    header.writeUInt32LE(payload.length, offset + 14);
    header.writeUInt32LE(size ?? data.length, offset + 18);
    header.writeUInt16LE(filename.length, offset + 22);
  }
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + filename.length, 12);
  end.writeUInt32LE(local.length + filename.length + payload.length, 16);
  return Buffer.concat([local, filename, payload, central, filename, end]);
}
