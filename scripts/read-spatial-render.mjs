#!/usr/bin/env node
/**
 * Reads the rendered frames back as pixels and says what is in them: the share of
 * the viewport that stopped being background, and how much of it landed on the
 * colours the registry gives the cloud and the arm.
 *
 * A frame that only holds a border and a count would pass a "does the file exist"
 * check. This is the check that says a cloud was drawn.
 *
 *   npx electron scripts/read-spatial-render.mjs renders/KEPL-78
 */
import { app, nativeImage } from 'electron';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const dir = path.resolve(process.argv[2] ?? 'renders/KEPL-78');
const probe = JSON.parse(readFileSync(path.join(dir, 'probe.json'), 'utf8'));
const pictures = readdirSync(dir)
  .filter((name) => name.endsWith('.png'))
  .sort();

const CANVAS = [7, 8, 10];
const near = (r, g, b, want, slack) =>
  Math.abs(r - want[0]) <= slack && Math.abs(g - want[1]) <= slack && Math.abs(b - want[2]) <= slack;

const rows = [];
for (const name of pictures) {
  const absolute = path.join(dir, name);
  const entry = probe.find((item) => path.basename(item.file) === name);
  const image = nativeImage.createFromPath(absolute);
  const size = image.getSize();
  const bitmap = image.toBitmap();
  const pad = 4;
  const stride = size.width * pad;
  // The viewport's own rectangle, in the frame's pixels, as the DOM measured it
  // at the moment the picture was taken. Frames here are 1x, so CSS pixels are
  // image pixels.
  const box = name.includes('-viewport')
    ? { left: 0, top: 0, cssWidth: size.width, cssHeight: size.height }
    : (entry?.spatial?.canvas ?? { left: 0, top: 0, cssWidth: size.width, cssHeight: size.height });
  let lit = 0;
  let cloud = 0;
  let arm = 0;
  let total = 0;
  for (let y = box.top; y < Math.min(size.height, box.top + box.cssHeight); y += 1) {
    for (let x = box.left; x < Math.min(size.width, box.left + box.cssWidth); x += 1) {
      const at = y * stride + x * pad;
      const blue = bitmap[at];
      const green = bitmap[at + 1];
      const red = bitmap[at + 2];
      total += 1;
      if (!near(red, green, blue, CANVAS, 2)) lit += 1;
      // Everything in this shell except the cloud is achromatic: the surfaces are
      // greys and the badges are greys. A pixel whose blue is clear of its red is
      // a point, whatever the shader's intensity did to the token colour.
      if (blue - red > 25) cloud += 1;
      if (near(red, green, blue, [67, 67, 69], 22) || near(red, green, blue, [156, 156, 157], 30)) arm += 1;
    }
  }
  // A coarse map, so a frame can be reasoned about without opening it: `#` is a
  // cell whose pixels are mostly cloud, `+` a cell with some, `.` a dark one.
  const columns = 60;
  const lines = 22;
  const map = [];
  for (let row = 0; row < lines; row += 1) {
    let line = '';
    for (let column = 0; column < columns; column += 1) {
      const x0 = box.left + Math.floor((column * box.cssWidth) / columns);
      const x1 = box.left + Math.floor(((column + 1) * box.cssWidth) / columns);
      const y0 = box.top + Math.floor((row * box.cssHeight) / lines);
      const y1 = box.top + Math.floor(((row + 1) * box.cssHeight) / lines);
      let points = 0;
      let cells = 0;
      for (let y = y0; y < Math.min(size.height, y1); y += 2) {
        for (let x = x0; x < Math.min(size.width, x1); x += 2) {
          const at = y * stride + x * pad;
          cells += 1;
          if (bitmap[at] - bitmap[at + 2] > 25) points += 1;
        }
      }
      const share = cells === 0 ? 0 : points / cells;
      line += share > 0.4 ? '#' : share > 0.08 ? '+' : share > 0 ? ':' : '.';
    }
    map.push(line);
  }
  rows.push({
    file: path.relative(process.cwd(), absolute),
    map,
    state: name.split('-')[0],
    size: `${size.width}x${size.height}`,
    count: entry?.spatial?.count ?? null,
    phase: entry?.spatial?.phase ?? null,
    pixelsInViewport: total,
    litShare: +(lit / total).toFixed(4),
    cloudPixels: cloud,
    armPixels: arm,
  });
}
console.log(JSON.stringify(rows, null, 2));
app.exit(0);
