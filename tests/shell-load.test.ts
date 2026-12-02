/**
 * The shell with 2,000 runs and 1,000 files in it.
 *
 * The step asks for no frame over 50 ms. A frame is a browser measurement, and this file runs in
 * Node, so what it measures is the work the shell does between frames: building the palette index,
 * answering a query against it, and computing the visible window of a 10,000 row list. Those are
 * the three places a big project turns a keystroke into a stall.
 *
 * The timing assertion is guarded the way every timing assertion in this build is: it prints the
 * load average and the core count beside the verdict and only judges when the machine was not
 * already busier than its cores. The counts — rows, allocations — are asserted either way, because
 * contention makes a frame late, not expensive.
 */
import { cpus, loadavg } from 'node:os';
import { describe, expect, it } from 'vitest';
import { paletteIndex, searchPalette } from '../src/renderer/src/design/palette.ts';
import { visibleWindow } from '../src/renderer/src/design/virtual-list.ts';

const RUNS = Array.from({ length: 2000 }, (_, index) => ({ id: `run-${index}`, detail: `attempt-${index}` }));
const FILES = Array.from({ length: 1000 }, (_, index) => `src/module-${index}/policy.py`);

const cores = cpus().length;
const load = loadavg()[0] ?? 0;
const quiet = load < cores;
const verdict = `${(load / cores).toFixed(2)} load per core (${load.toFixed(2)} on ${cores})`;

describe('the shell with a big project', () => {
  it('indexes 2,000 runs and 1,000 files and answers a query inside a frame', () => {
    const start = performance.now();
    const items = paletteIndex({ files: FILES, runs: RUNS, datasets: [], embodiments: [], signals: [], actions: [] });
    const built = performance.now() - start;
    expect(items).toHaveLength(3000);
    expect(items.filter((item) => item.kind === 'run')).toHaveLength(2000);

    const queryStart = performance.now();
    const results = searchPalette(items, 'policy.py', 8);
    const searched = performance.now() - queryStart;
    expect(results).toHaveLength(8);
    console.log(`palette: index ${built.toFixed(1)} ms, query ${searched.toFixed(1)} ms — ${verdict}${quiet ? '' : ', not judged'}`);
    if (quiet) {
      expect(built).toBeLessThan(50);
      expect(searched).toBeLessThan(50);
    }
  });

  it('computes the visible window of 10,000 rows without touching them all', () => {
    const start = performance.now();
    const window = visibleWindow({ rowHeight: 24, overscan: 6, viewport: { offset: 120_000, height: 600 }, total: 10_000 });
    const elapsed = performance.now() - start;
    // The count is the per-unit cost the guard cannot hide: 600/24 + overscan on both sides.
    expect(window.rows).toBe(37);
    expect(window.rows).toBeGreaterThan(0);
    expect(window.first).toBeGreaterThan(4900);
    console.log(`virtual window: ${window.rows} rows for 10,000, ${elapsed.toFixed(2)} ms — ${verdict}${quiet ? '' : ', not judged'}`);
    if (quiet) expect(elapsed).toBeLessThan(50);
  });
});
