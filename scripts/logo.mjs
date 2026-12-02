#!/usr/bin/env node
/**
 * The mark, from geometry: two interlocking orthogonal glyphs, every corner rounded at one
 * radius. This file owns the numbers and emits everything else from them:
 *
 *   design/logo/kepler-logo.svg          the mark, `currentColor` (the one the UI uses)
 *   design/logo/kepler-logo-white.svg    the mark in white, for a dark ground
 *   design/logo/kepler-logo-black.svg    the mark in black, for a light ground
 *   design/logo/kepler-logo-small.svg     the interlock opened by a pixel, for 16 and 20 px
 *   docs/design/logo/overlay.png          the mark over the owner's PNG at 50 %, greyscale
 *   docs/design/logo/overlay.probe.txt    the offsets and the overlap, in px, beside the frame
 *
 * The overlay is drawn from the SVG file this script wrote, not from a second copy of the
 * numbers: the path is parsed back out of `kepler-logo.svg` and rasterised, so the picture is
 * a picture of the artefact a person will open. A rasteriser that recomputed the shape from
 * the constants would prove the constants agree with themselves, which is not the claim.
 *
 * The coordinates are the owner's PNG's own pixels (1254x1254), on an integer grid. They were
 * measured off the source and fitted — union of the six corner-rounded blocks per glyph, corner
 * radius solved at 24 — not traced. Re-run this file after touching the geometry:
 *
 *   node scripts/logo.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

/** Every corner, in the source PNG's pixels. Solved against the source; see docs/design/audit.md. */
export const RADIUS = 24;

/**
 * Two glyphs, each a central block with two lower legs, interlocking into the other's notch.
 * Source pixel coordinates, y down. The vertices alternate horizontal and vertical edges, so
 * the outline is a polyomino and every corner is a single radius.
 */
export const GLYPHS = [
  // the upper glyph
  [[409, 475], [539, 475], [539, 304], [716, 304], [716, 475], [847, 475], [847, 643], [708, 643], [708, 475], [548, 475], [548, 644], [409, 644]],
  // the lower glyph, its central block inside the upper glyph's notch
  [[379, 776], [546, 776], [546, 640], [709, 640], [709, 776], [873, 776], [873, 944], [713, 944], [713, 776], [540, 776], [540, 944], [379, 944]],
];

/** The mark's tight box in source pixels; the artboard is this, shifted to 0 and centred in 640. */
const ART = 640;

const f = (v) => Math.round(v * 100) / 100;

/** Fit a glyph set into the 640 artboard: fill the height, centre on x, scale uniformly. */
function fit(glyphs) {
  const xs = glyphs.flat().map((p) => p[0]);
  const ys = glyphs.flat().map((p) => p[1]);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys);
  const scale = ART / (y1 - y0);
  const dx = (ART - (x1 - x0) * scale) / 2 - x0 * scale;
  const dy = -y0 * scale;
  return { scale, dx, dy, x0, y0, x1, y1 };
}

/** One rounded orthogonal polygon as SVG path data, arcs at every vertex. */
function pathData(points, radius, map) {
  const n = points.length;
  const len = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1]);
  let d = '';
  for (let k = 0; k < n; k++) {
    const p = points[k];
    const a = points[(k - 1 + n) % n];
    const b = points[(k + 1) % n];
    const l1 = len(a, p);
    const l2 = len(p, b);
    const t = Math.min(radius, l1 / 2, l2 / 2);
    const u1 = [(p[0] - a[0]) / l1, (p[1] - a[1]) / l1];
    const u2 = [(b[0] - p[0]) / l2, (b[1] - p[1]) / l2];
    const p1 = [p[0] - u1[0] * t, p[1] - u1[1] * t];
    const p2 = [p[0] + u2[0] * t, p[1] + u2[1] * t];
    const sweep = u1[0] * u2[1] - u1[1] * u2[0] > 0 ? 1 : 0;
    const X = (v) => f(v * map.scale + map.dx);
    const Y = (v) => f(v * map.scale + map.dy);
    d += (k === 0 ? `M ${X(p1[0])} ${Y(p1[1])}` : `L ${X(p1[0])} ${Y(p1[1])}`) + ' ';
    d += `A ${f(t * map.scale)} ${f(t * map.scale)} 0 0 ${sweep} ${X(p2[0])} ${Y(p2[1])} `;
  }
  return d.trim() + ' Z';
}

/**
 * The small-size variant: the two glyphs drawn sixteen source pixels further apart, so the
 * channel between them stays above a pixel at 16 and 20. Every other gap in the mark is 160 px
 * and survives untouched; this one is 16 px and closes.
 */
function smallGlyphs(gap) {
  return [GLYPHS[0].map(([x, y]) => [x, y - gap]), GLYPHS[1].map(([x, y]) => [x, y + gap])];
}

function svg(fill, glyphs = GLYPHS) {
  const map = fit(glyphs);
  const d = glyphs.map((g) => pathData(g, RADIUS, map)).join(' ');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${ART} ${ART}" role="img" aria-label="Kepler">\n  <path fill="${fill}" fill-rule="evenodd" d="${d}"/>\n</svg>\n`;
}

// ---- an SVG path reader, for the arcs this file writes -------------------------------------
/**
 * Flatten the `M L A Z` path this file emits into a closed polyline, in artboard units. Only the
 * commands the emitter uses exist here; a path with anything else throws rather than silently
 * drawing a different shape.
 */
export function flatten(d) {
  const tokens = d.match(/[MLAZ]|-?\d*\.?\d+/g) ?? [];
  const loop = [];
  let i = 0;
  let cur = [0, 0];
  let start = [0, 0];
  const num = () => Number(tokens[i++]);
  while (i < tokens.length) {
    const cmd = tokens[i++];
    if (cmd === 'M') {
      cur = [num(), num()];
      start = cur;
      loop.push(cur);
    } else if (cmd === 'L') {
      cur = [num(), num()];
      loop.push(cur);
    } else if (cmd === 'A') {
      const rx = num();
      const ry = num();
      num(); // x-axis rotation, always 0 here
      const large = num();
      const sweep = num();
      const end = [num(), num()];
      for (const p of arcPoints(cur, end, rx, ry, large, sweep)) loop.push(p);
      cur = end;
    } else if (cmd === 'Z' || cmd === 'z') {
      cur = start;
    } else {
      throw new Error(`logo: unsupported path command ${cmd}`);
    }
  }
  return loop;
}

/** Circular-arc endpoint-to-centre conversion (SVG 1.1 F.6.5), flattened to `steps` points. */
function arcPoints(p0, p1, rx, ry, large, sweep) {
  if (p0[0] === p1[0] && p0[1] === p1[1]) return [];
  rx = Math.abs(rx);
  ry = Math.abs(ry);
  const phi = 0;
  const dx = (p0[0] - p1[0]) / 2;
  const dy = (p0[1] - p1[1]) / 2;
  const x1p = Math.cos(phi) * dx + Math.sin(phi) * dy;
  const y1p = -Math.sin(phi) * dx + Math.cos(phi) * dy;
  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) {
    rx *= Math.sqrt(lambda);
    ry *= Math.sqrt(lambda);
  }
  const sign = large === sweep ? -1 : 1;
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  const co = sign * Math.sqrt(Math.max(0, num / den));
  const cxp = (co * rx * y1p) / ry;
  const cyp = (-co * ry * x1p) / rx;
  const cx = Math.cos(phi) * cxp - Math.sin(phi) * cyp + (p0[0] + p1[0]) / 2;
  const cy = Math.sin(phi) * cxp + Math.cos(phi) * cyp + (p0[1] + p1[1]) / 2;
  const ang = (ux, uy, vx, vy) => {
    const dot = ux * vx + uy * vy;
    const len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    let a = Math.acos(Math.min(1, Math.max(-1, dot / len)));
    if (ux * vy - uy * vx < 0) a = -a;
    return a;
  };
  const a0 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let da = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!sweep && da > 0) da -= 2 * Math.PI;
  if (sweep && da < 0) da += 2 * Math.PI;
  const steps = Math.max(2, Math.ceil(Math.abs(da) / 0.05));
  const pts = [];
  for (let s = 1; s <= steps; s++) {
    const a = a0 + (da * s) / steps;
    pts.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
  }
  return pts;
}

// ---- rasteriser: even-odd scanline coverage of one or more flattened loops -------------------
function insideLoops(loops, px, py) {
  let inside = false;
  for (const loop of loops) {
    for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
      const xi = loop[i][0];
      const yi = loop[i][1];
      const xj = loop[j][0];
      const yj = loop[j][1];
      if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}
function coverageRow(loops, yc, w, x0) {
  const xs = [];
  for (const loop of loops) {
    for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
      const xi = loop[i][0];
      const yi = loop[i][1];
      const xj = loop[j][0];
      const yj = loop[j][1];
      if (yi > yc !== yj > yc) xs.push(((xj - xi) * (yc - yi)) / (yj - yi) + xi);
    }
  }
  xs.sort((a, b) => a - b);
  const cover = new Float64Array(w);
  for (let i = 0; i + 1 < xs.length; i += 2) {
    const a = xs[i] + x0;
    const b = xs[i + 1] + x0;
    if (b <= 0 || a >= w) continue;
    const A = Math.max(0, a);
    const B = Math.min(w, b);
    const ia = Math.floor(A);
    const ib = Math.floor(B);
    if (ia >= ib) cover[ia] += B - A;
    else {
      cover[ia] += ia + 1 - A;
      for (let x = ia + 1; x < ib; x++) cover[x] += 1;
      cover[ib] += B - ib;
    }
  }
  return cover;
}

function pngEncode(w, h, rgb) {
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
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Read the owner's PNG (8-bit RGB, non-interlaced) to luminance, or throw by name. */
function readLuma(file) {
  const buf = readFileSync(file);
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error(`logo: ${file} is not a PNG`);
  let off = 8;
  let w = 0;
  let h = 0;
  let colorType = 0;
  let bitDepth = 0;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      if (data[12] !== 0) throw new Error('logo: interlaced PNG is not read here');
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) {
    throw new Error(`logo: expected 8-bit RGB or RGBA, got depth ${bitDepth} type ${colorType}`);
  }
  const channels = colorType === 2 ? 3 : 4;
  const stride = w * channels;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const px = Buffer.alloc(h * stride);
  let pos = 0;
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const filter = raw[pos++];
    const line = Buffer.from(raw.subarray(pos, pos + stride));
    pos += stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? line[i - channels] : 0;
      const b = prev[i];
      const c = i >= channels ? prev[i - channels] : 0;
      let v = line[i];
      if (filter === 1) v = (v + a) & 255;
      else if (filter === 2) v = (v + b) & 255;
      else if (filter === 3) v = (v + ((a + b) >> 1)) & 255;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v = (v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
      }
      line[i] = v;
    }
    line.copy(px, y * stride);
    prev = line;
  }
  const luma = new Float64Array(w * h);
  for (let i = 0; i < w * h; i++) {
    luma[i] = (0.299 * px[i * channels] + 0.587 * px[i * channels + 1] + 0.114 * px[i * channels + 2]) / 255;
  }
  return { width: w, height: h, luma };
}

function main() {
  const logoDir = path.join(root, 'design/logo');
  const outDir = path.join(root, 'docs/design/logo');

  writeFileSync(path.join(logoDir, 'kepler-logo.svg'), svg('currentColor'));
  writeFileSync(path.join(logoDir, 'kepler-logo-white.svg'), svg('#FFFFFF'));
  writeFileSync(path.join(logoDir, 'kepler-logo-black.svg'), svg('#000000'));
  writeFileSync(path.join(logoDir, 'kepler-logo-small.svg'), svg('currentColor', smallGlyphs(16)));

  // The UI reads the same geometry from one module, so a component and the file cannot drift.
  const canonical = fit(GLYPHS);
  const small = fit(smallGlyphs(16));
  const markTs =
    "/**\n" +
    " * The mark's path, as the renderer draws it. Generated by scripts/logo.mjs from the geometry in\n" +
    " * that file; tests/logo.test.tsx fails when it drifts from design/logo/kepler-logo.svg.\n" +
    " *\n" +
    " * It is a path rather than a file on disk because the mark is inline in the chrome, Home's empty\n" +
    " * state and the About panel, and an <img> cannot take currentColor, so the chrome could not colour\n" +
    " * it.\n" +
    " */\n" +
    `export const MARK_VIEWBOX = ${ART};\n\n` +
    "/** The canonical mark, currentColor. */\n" +
    `export const MARK_PATH =\n  '${GLYPHS.map((g) => pathData(g, RADIUS, canonical)).join(' ')}';\n\n` +
    "/** The small size: the two glyphs drawn apart so the interlock survives at 16 and 20. */\n" +
    `export const MARK_SMALL_PATH =\n  '${smallGlyphs(16).map((g) => pathData(g, RADIUS, small)).join(' ')}';\n`;

  writeFileSync(path.join(root, 'src/renderer/src/components/kit/mark.ts'), markTs);

  // The overlay is a picture of the file just written, read back and flattened.
  const written = readFileSync(path.join(logoDir, 'kepler-logo.svg'), 'utf8');
  const d = /d="([^"]+)"/.exec(written)?.[1];
  if (!d) throw new Error('logo: the SVG carries no path');
  // two subpaths in one `d`: split on the second `M`
  const parts = d.split(/(?=M )/).filter(Boolean);
  const loops = parts.map((p) => flatten(p));

  const source = path.join(logoDir, 'kepler-logo-source.png');
  const { width: W, height: H, luma } = readLuma(source);
  // The flattened path is in the artboard's units. Invert the canonical fit so the mark lands on
  // the source pixels it was measured on.
  const map = fit(GLYPHS);
  const loopsSrc = loops.map((loop) =>
    loop.map(([x, y]) => [(x - map.dx) / map.scale, (y - map.dy) / map.scale]),
  );
  const rgb = Buffer.alloc(W * H * 3);
  const VS = 4;
  let inter = 0;
  let uni = 0;
  let sourceArea = 0;
  let modelArea = 0;
  let diff = 0;
  const modelMask = new Uint8Array(W * H);
  const sourceMask = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    const acc = new Float64Array(W);
    for (let s = 0; s < VS; s++) {
      const row = coverageRow(loopsSrc, y + (s + 0.5) / VS, W, 0);
      for (let x = 0; x < W; x++) acc[x] += row[x];
    }
    for (let x = 0; x < W; x++) {
      const m = acc[x] / VS >= 0.5 ? 1 : 0;
      modelMask[y * W + x] = m;
      const sm = luma[y * W + x] > 128 / 255 ? 1 : 0;
      sourceMask[y * W + x] = sm;
      modelArea += m;
      sourceArea += sm;
      if (m && sm) inter++;
      if (m || sm) uni++;
      if (m !== sm) diff++;
    }
  }
  // the 50 % overlay: white ground, source ink at half, then the mark at half, in greyscale
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      // the owner's PNG is a white mark on black, so the source's ink is its luminance
      const sInk = luma[y * W + x];
      const m = modelMask[y * W + x];
      let c = 1;
      c *= 1 - 0.5 * sInk;
      c *= 1 - 0.5 * m;
      const v = Math.round(Math.min(1, Math.max(0, c)) * 255);
      rgb[(y * W + x) * 3] = v;
      rgb[(y * W + x) * 3 + 1] = v;
      rgb[(y * W + x) * 3 + 2] = v;
    }
  }
  writeFileSync(path.join(outDir, 'overlay.png'), pngEncode(W, H, rgb));

  // per-element offsets: the mark's boundary against the source's boundary, per glyph
  const dt = (mask) => {
    const b = new Uint8Array(W * H);
    for (let y = 1; y < H - 1; y++)
      for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        if (mask[i] !== mask[i - 1] || mask[i] !== mask[i + 1] || mask[i] !== mask[i - W] || mask[i] !== mask[i + W]) b[i] = 1;
      }
    // two-pass chamfer, close enough for a px figure at this size
    const d = new Float64Array(W * H).fill(1e9);
    for (let i = 0; i < W * H; i++) if (b[i]) d[i] = 0;
    for (let y = 1; y < H - 1; y++)
      for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        d[i] = Math.min(d[i], d[i - 1] + 1, d[i - W] + 1, d[i - W - 1] + 1.4142, d[i - W + 1] + 1.4142);
      }
    for (let y = H - 2; y >= 1; y--)
      for (let x = W - 2; x >= 1; x--) {
        const i = y * W + x;
        d[i] = Math.min(d[i], d[i + 1] + 1, d[i + W] + 1, d[i + W + 1] + 1.4142, d[i + W - 1] + 1.4142);
      }
    return d;
  };
  const dtSource = dt(sourceMask);
  const dtModel = dt(modelMask);
  const glyphOf = (x, y) => (y < 660 ? 0 : 1);
  const per = [0, 0];
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      const g = glyphOf(x, y);
      if (modelMask[i] !== modelMask[i - 1] || modelMask[i] !== modelMask[i + 1] || modelMask[i] !== modelMask[i - W] || modelMask[i] !== modelMask[i + W]) {
        if (dtSource[i] > per[g]) per[g] = dtSource[i];
      }
      if (sourceMask[i] !== sourceMask[i - 1] || sourceMask[i] !== sourceMask[i + 1] || sourceMask[i] !== sourceMask[i - W] || sourceMask[i] !== sourceMask[i + W]) {
        if (dtModel[i] > per[g]) per[g] = dtModel[i];
      }
    }

  const worst = Math.max(...per);
  const to16 = (v) => (v * 16) / (map.y1 - map.y0);
  const probe = [
    `source: ${path.relative(root, source)} ${W}x${H}`,
    `artboard: ${ART} units; mark box ${map.x1 - map.x0}x${map.y1 - map.y0} source px; scale ${map.scale.toFixed(3)}; radius ${RADIUS}`,
    `overlap: IoU ${(inter / uni).toFixed(5)} · area ratio ${(modelArea / sourceArea).toFixed(4)} · differing px ${diff} (${((diff / (W * H)) * 100).toFixed(3)} %)`,
    `per-element max offset, px at ${W}: upper glyph ${per[0].toFixed(2)} · lower glyph ${per[1].toFixed(2)} · worst ${worst.toFixed(2)}`,
    `worst at 16 px: ${to16(worst).toFixed(2)} px · at 32 px: ${(to16(worst) * 2).toFixed(2)} px`,
  ].join('\n');
  writeFileSync(path.join(outDir, 'overlay.probe.txt'), probe + '\n');
  console.log(probe);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
