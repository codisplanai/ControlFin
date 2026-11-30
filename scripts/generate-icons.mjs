import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { resolve } from 'node:path';

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function createIconPng(size, maskable = false) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const pad = maskable ? Math.round(size * 0.12) : Math.round(size * 0.06);
  const radius = Math.round(size * 0.16);

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < size; x++) {
      const px = rowStart + 1 + x * 4;
      // Background slate-900 (#0f172a) with emerald-500 (#10b981) geometric ledger bars
      let r = 15;
      let g = 23;
      let b = 42;
      let a = 255;

      const inner = x >= pad && x < size - pad && y >= pad && y < size - pad;
      if (!maskable && !inner) {
        a = 0;
      } else {
        // Rounded badge border accent
        const cx = Math.min(Math.max(x, pad + radius), size - pad - radius);
        const cy = Math.min(Math.max(y, pad + radius), size - pad - radius);
        const dist = Math.hypot(x - cx, y - cy);
        if (!maskable && dist > radius) {
          a = 0;
        } else {
          const nx = (x - pad) / (size - 2 * pad);
          const ny = (y - pad) / (size - 2 * pad);
          // Stylized "CF" / financial bars
          const bar1 = nx >= 0.22 && nx <= 0.34 && ny >= 0.45 && ny <= 0.78;
          const bar2 = nx >= 0.44 && nx <= 0.56 && ny >= 0.30 && ny <= 0.78;
          const bar3 = nx >= 0.66 && nx <= 0.78 && ny >= 0.20 && ny <= 0.78;
          const base = nx >= 0.18 && nx <= 0.82 && ny >= 0.80 && ny <= 0.86;
          if (bar1 || bar2 || bar3) {
            r = 16;
            g = 185;
            b = 129;
          } else if (base) {
            r = 248;
            g = 250;
            b = 252;
          }
        }
      }
      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = a;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const outDir = resolve('public/icons');
mkdirSync(outDir, { recursive: true });
writeFileSync(resolve(outDir, 'icon-192.png'), createIconPng(192, false));
writeFileSync(resolve(outDir, 'icon-512.png'), createIconPng(512, false));
writeFileSync(resolve(outDir, 'icon-maskable-512.png'), createIconPng(512, true));
console.log('Generated PNG icons in public/icons');

