/** Dependency-free ZIP STORE writer for bounded browser downloads. UTF-8 paths, no ZIP64. */
const encoder = new TextEncoder();
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = (n & 1) ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
export function zipBlob(entries) {
  if (entries.length > 65535) throw new Error('数据包文件数量超出浏览器 ZIP 上限。');
  const parts = [], central = [], seen = new Set();
  let offset = 0, centralSize = 0;
  for (const entry of entries) {
    const path = entry.name;
    if (!path || /[\\:\x00-\x1f]/.test(path) || path.split('/').some(p => ['', '.', '..'].includes(p)) || seen.has(path.toLowerCase())) {
      throw new Error('数据包包含重复或不安全的文件路径。');
    }
    seen.add(path.toLowerCase());
    const name = encoder.encode(path), bytes = entry.bytes;
    if (name.length > 65535 || !(bytes instanceof Uint8Array) || bytes.length > 0xffffffff) throw new Error('ZIP 文件条目无效。');
    const checksum = crc32(bytes), header = new Uint8Array(30), h = new DataView(header.buffer);
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x800, true);
    h.setUint16(12, 0x21, true); h.setUint32(14, checksum, true);
    h.setUint32(18, bytes.length, true); h.setUint32(22, bytes.length, true); h.setUint16(26, name.length, true);
    parts.push(header, name, bytes);
    const record = new Uint8Array(46), d = new DataView(record.buffer);
    d.setUint32(0, 0x02014b50, true); d.setUint16(4, 20, true); d.setUint16(6, 20, true); d.setUint16(8, 0x800, true);
    d.setUint16(14, 0x21, true); d.setUint32(16, checksum, true); d.setUint32(20, bytes.length, true);
    d.setUint32(24, bytes.length, true); d.setUint16(28, name.length, true); d.setUint32(42, offset, true);
    central.push(record, name); centralSize += record.length + name.length;
    offset += header.length + name.length + bytes.length;
    if (offset + centralSize > 0xffffffff) throw new Error('数据包超出 ZIP 大小上限。');
  }
  const end = new Uint8Array(22), e = new DataView(end.buffer);
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, entries.length, true); e.setUint16(10, entries.length, true);
  e.setUint32(12, centralSize, true); e.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end], { type: 'application/zip' });
}
