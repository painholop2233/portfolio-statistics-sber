const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const outDir = path.resolve(__dirname, '../electron/resources');
const pngPath = path.join(outDir, 'icon.png');
const icoPath = path.join(outDir, 'icon.ico');

if (fs.existsSync(pngPath) && fs.existsSync(icoPath)) {
  process.exit(0);
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function encodePng(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function blend(buf, idx, r, g, b, a) {
  if (a <= 0) return;
  const srcA = a / 255;
  const dstA = buf[idx + 3] / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return;
  buf[idx] = Math.round((r * srcA + buf[idx] * dstA * (1 - srcA)) / outA);
  buf[idx + 1] = Math.round((g * srcA + buf[idx + 1] * dstA * (1 - srcA)) / outA);
  buf[idx + 2] = Math.round((b * srcA + buf[idx + 2] * dstA * (1 - srcA)) / outA);
  buf[idx + 3] = Math.round(outA * 255);
}

function distSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function inRoundRect(px, py, x, y, w, h, rad) {
  const cx = Math.max(x + rad, Math.min(x + w - rad, px));
  const cy = Math.max(y + rad, Math.min(y + h - rad, py));
  if (px >= x + rad && px <= x + w - rad && py >= y && py <= y + h) return 1;
  if (py >= y + rad && py <= y + h - rad && px >= x && px <= x + w) return 1;
  const d = Math.hypot(px - cx, py - cy);
  return Math.max(0, Math.min(1, rad + 0.5 - d));
}

function renderPng(size) {
  const buf = Buffer.alloc(size * size * 4);
  const s = size / 512;
  const bars = [
    { x: 116, y: 292, w: 52, h: 104, color: [147, 197, 253] },
    { x: 194, y: 232, w: 52, h: 164, color: [191, 219, 254] },
    { x: 272, y: 180, w: 52, h: 216, color: [255, 255, 255] },
    { x: 350, y: 128, w: 52, h: 268, color: [255, 255, 255] },
  ];
  const pts = [
    [116, 244],
    [198, 186],
    [278, 206],
    [388, 104],
  ];
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const idx = (py * size + px) * 4;
      const t = (px + py) / (2 * size);
      const bgR = Math.round(30 + (37 - 30) * t);
      const bgG = Math.round(64 + (99 - 64) * t);
      const bgB = Math.round(175 + (235 - 175) * t);
      const bgCov = inRoundRect(px + 0.5, py + 0.5, 0, 0, size, size, size * (112 / 512));
      if (bgCov > 0) {
        buf[idx] = bgR;
        buf[idx + 1] = bgG;
        buf[idx + 2] = bgB;
        buf[idx + 3] = Math.round(bgCov * 255);
      }
      for (const bar of bars) {
        const cov = inRoundRect(
          px + 0.5,
          py + 0.5,
          bar.x * s,
          bar.y * s,
          bar.w * s,
          bar.h * s,
          Math.max(1, 12 * s)
        );
        if (cov > 0) {
          blend(buf, idx, bar.color[0], bar.color[1], bar.color[2], Math.round(cov * 255));
        }
      }
      let minD = 99999;
      for (let k = 0; k < pts.length - 1; k++) {
        const d = distSegment(
          px + 0.5,
          py + 0.5,
          pts[k][0] * s,
          pts[k][1] * s,
          pts[k + 1][0] * s,
          pts[k + 1][1] * s
        );
        if (d < minD) minD = d;
      }
      const lineCov = Math.max(0, Math.min(1, Math.max(1, 12 * s) + 0.5 - minD));
      const dotD = Math.hypot(px + 0.5 - 388 * s, py + 0.5 - 104 * s);
      const dotCov = Math.max(0, Math.min(1, Math.max(1.2, 18 * s) + 0.5 - dotD));
      const emCov = Math.max(lineCov, dotCov);
      if (emCov > 0) blend(buf, idx, 52, 211, 153, Math.round(emCov * 255));
    }
  }
  return encodePng(size, size, buf);
}

function buildIco(sizes) {
  const pngs = sizes.map((sz) => ({ size: sz, data: renderPng(sz) }));
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);

  let offset = 6 + pngs.length * 16;
  const entries = [];
  for (const item of pngs) {
    const entry = Buffer.alloc(16);
    entry[0] = item.size >= 256 ? 0 : item.size;
    entry[1] = item.size >= 256 ? 0 : item.size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(item.data.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += item.data.length;
    entries.push(entry);
  }
  return Buffer.concat([header, ...entries, ...pngs.map((p) => p.data)]);
}

fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(pngPath, renderPng(512));
fs.writeFileSync(icoPath, buildIco([16, 32, 48, 64, 128, 256]));
