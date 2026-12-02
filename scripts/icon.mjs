#!/usr/bin/env node
/**
 * The app icon: the mark on a #0A0A0A squircle at Apple's icon grid, as an `.icns`, a Windows
 * `.ico` and a favicon.
 *
 * The mark is read back out of `design/logo/kepler-logo.svg` and flattened, so the icon draws the
 * same path the chrome does and cannot drift from it. The squircle is a superellipse (n = 5), not a
 * rounded rectangle: Apple's grid is a continuous curve rather than four arcs and a straight run,
 * and a rounded rectangle reads as a different family beside the system's own icons.
 *
 * Apple's grid, as used here: a 1024 canvas, the tile 824 square and centred (100 px all round), so
 * the icon has the margin macOS draws beside every other icon in the dock. The mark is set to 58 %
 * of the tile, white, centred on the black.
 *
 * Outputs:
 *   build/icon.png                      1024, the Linux/`electron` window icon
 *   build/icon.icns                     macOS, the sizes iconutil expects
 *   build/icon.ico                      Windows, 16 through 256
 *   src/renderer/public/favicon.ico      16 and 32, the renderer's tab
 *   docs/design/logo/icon-1024.png      the icon beside its probe for the audit
 *
 *   node scripts/icon.mjs
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import zlib from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { flatten } from './logo.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

const CANVAS = 1024;
const TILE = 824;
const TILE_AT = (CANVAS - TILE) / 2;
const N = 5; // superellipse exponent
const MARK_FRACTION = 0.58;
const TILE_INK = [0x0a, 0x0a, 0x0a];
const MARK_INK = [0xff, 0xff, 0xff];

/** The canonical mark, flattened, scaled to `height` and centred on (cx, cy). */
function markLoops(height) {
  const svg = readFileSync(path.join(root, 'design/logo/kepler-logo.svg'), 'utf8');
  const d = /d="([^"]+)"/.exec(svg)?.[1];
  if (!d) throw new Error('icon: kepler-logo.svg carries no path');
  const loops = d
    .split(/(?=M )/)
    .filter(Boolean)
    .map((part) => flatten(part));
  const xs = loops.flat().map((p) => p[0]);
  const ys = loops.flat().map((p) => p[1]);
  const w = Math.max(...xs) - Math.min(...xs);
  const h = Math.max(...ys) - Math.min(...ys);
  const s = height / h;
  const cx = CANVAS / 2;
  const cy = CANVAS / 2;
  const mx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const my = (Math.min(...ys) + Math.max(...ys)) / 2;
  return { loops: loops.map((loop) => loop.map(([x, y]) => [(x - mx) * s + cx, (y - my) * s + cy])), width: w * s };
}

function insideSuperellipse(x, y) {
  const dx = Math.abs(x - CANVAS / 2) / (TILE / 2);
  const dy = Math.abs(y - CANVAS / 2) / (TILE / 2);
  return Math.pow(dx, N) + Math.pow(dy, N) <= 1;
}
function insideMark(loops, x, y) {
  let inside = false;
  for (const loop of loops) {
    for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
      const xi = loop[i][0];
      const yi = loop[i][1];
      const xj = loop[j][0];
      const yj = loop[j][1];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

function rgbaPng(size, loops) {
  const SS = 3;
  const out = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let covered = 0;
      let r = 0;
      let g = 0;
      let b = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const ux = ((x + (sx + 0.5) / SS) / size) * CANVAS;
          const uy = ((y + (sy + 0.5) / SS) / size) * CANVAS;
          if (!insideSuperellipse(ux, uy)) continue;
          covered++;
          const ink = insideMark(loops, ux, uy) ? MARK_INK : TILE_INK;
          r += ink[0];
          g += ink[1];
          b += ink[2];
        }
      }
      const o = (y * size + x) * 4;
      if (covered === 0) {
        out[o] = 0;
        out[o + 1] = 0;
        out[o + 2] = 0;
        out[o + 3] = 0;
      } else {
        out[o] = Math.round(r / covered);
        out[o + 1] = Math.round(g / covered);
        out[o + 2] = Math.round(b / covered);
        out[o + 3] = Math.round((covered / (SS * SS)) * 255);
      }
    }
  }
  return encodePng(size, size, out, true);
}

function encodePng(w, h, rgba, alpha) {
  const crcT = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  const crc = (b) => {
    let c = 0xffffffff;
    for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crcB = Buffer.alloc(4);
    crcB.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, crcB]);
  };
  const channels = alpha ? 4 : 3;
  const stride = w * channels;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = alpha ? 6 : 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** A Windows `.ico`: a header and one PNG-encoded image per size (Vista and later). */
function ico(pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  const entries = Buffer.alloc(16 * pngs.length);
  let offset = 6 + 16 * pngs.length;
  pngs.forEach((png, i) => {
    const size = png.size;
    const e = i * 16;
    entries[e] = size >= 256 ? 0 : size;
    entries[e + 1] = size >= 256 ? 0 : size;
    entries[e + 2] = 0;
    entries[e + 3] = 0;
    entries.writeUInt16LE(1, e + 4);
    entries.writeUInt16LE(32, e + 6);
    entries.writeUInt32LE(png.bytes.length, e + 8);
    entries.writeUInt32LE(offset, e + 12);
    offset += png.bytes.length;
  });
  return Buffer.concat([header, entries, ...pngs.map((p) => p.bytes)]);
}

function main() {
  const loops = markLoops(TILE * MARK_FRACTION).loops;
  const buildDir = path.join(root, 'build');
  const publicDir = path.join(root, 'src/renderer/public');
  const outDir = path.join(root, 'docs/design/logo');
  for (const dir of [buildDir, publicDir, outDir]) mkdirSync(dir, { recursive: true });

  const icon1024 = rgbaPng(1024, loops);
  writeFileSync(path.join(buildDir, 'icon.png'), icon1024);
  writeFileSync(path.join(outDir, 'icon-1024.png'), icon1024);

  // macOS: iconutil wants an .iconset of named sizes, then builds the .icns.
  const iconset = path.join(buildDir, 'icon.iconset');
  rmSync(iconset, { recursive: true, force: true });
  mkdirSync(iconset, { recursive: true });
  const named = [
    [16, 'icon_16x16.png'],
    [32, 'icon_16x16@2x.png'],
    [32, 'icon_32x32.png'],
    [64, 'icon_32x32@2x.png'],
    [128, 'icon_128x128.png'],
    [256, 'icon_128x128@2x.png'],
    [256, 'icon_256x256.png'],
    [512, 'icon_256x256@2x.png'],
    [512, 'icon_512x512.png'],
    [1024, 'icon_512x512@2x.png'],
  ];
  const cache = new Map();
  const at = (size) => {
    const hit = cache.get(size);
    if (hit) return hit;
    const png = size === 1024 ? icon1024 : rgbaPng(size, loops);
    cache.set(size, png);
    return png;
  };
  for (const [size, name] of named) writeFileSync(path.join(iconset, name), at(size));
  execFileSync('iconutil', ['-c', 'icns', iconset, '-o', path.join(buildDir, 'icon.icns')]);
  rmSync(iconset, { recursive: true, force: true });

  // Windows: 16 through 256, PNG-compressed entries.
  const icoSizes = [16, 32, 48, 64, 128, 256];
  writeFileSync(
    path.join(buildDir, 'icon.ico'),
    ico(icoSizes.map((size) => ({ size, bytes: at(size) }))),
  );

  // the renderer's tab
  writeFileSync(
    path.join(publicDir, 'favicon.ico'),
    ico([16, 32].map((size) => ({ size, bytes: at(size) }))),
  );

  const probe = [
    `grid: canvas ${CANVAS}, tile ${TILE} superellipse n=${N} at (${TILE_AT},${TILE_AT}), mark ${(TILE * MARK_FRACTION).toFixed(0)} (58 %)`,
    `tile ink #0A0A0A, mark #FFFFFF`,
    `icns: ${named.map(([size, name]) => `${name}=${size}`).join(' ')}`,
    `ico: ${icoSizes.join(', ')}`,
    `favicon: 16, 32`,
  ].join('\n');
  writeFileSync(path.join(outDir, 'icon.probe.txt'), probe + '\n');
  console.log(probe);
}

main();
