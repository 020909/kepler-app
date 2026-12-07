// @vitest-environment jsdom
/**
 * The data audit table's labels are whole words (M4).
 *
 * `chunk-seam`, `action-lag`, `stall` and `skew` are the four names a person scans for; a table that
 * ellipsized one would send them looking for a finding that is not there. The DOM keeps the full code
 * in a monospace chip, and the stylesheet gives the code column its own width and forbids wrapping in
 * the four label columns while the sentence wraps.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DataStation } from '../src/renderer/src/stations/data/DataStation.tsx';
import type { DataReady } from '../src/renderer/src/stations/data/data.ts';
import type { DatasetRecord } from '../src/main/data/datasets.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DATASET: DatasetRecord = { id: 'ds-0123456789abcdef', format: 'lerobot', episodes: 4, fps: 30, robot: 'so-101', licence: 'Apache-2.0' };
const SOURCE: DataReady = {
  status: 'ready',
  dataset: DATASET,
  root: '/lab/datasets/sample',
  episodes: [
    { index: 0, length: 100, success: true, skewMs: 2, tags: [] },
    { index: 1, length: 90, success: false, skewMs: 3, tags: [] },
    { index: 2, length: 80, success: true, skewMs: 4, tags: [] },
    { index: 3, length: 70, success: true, skewMs: 5, tags: [] },
  ],
  findings: [
    { code: 'chunk-seam', severity: 'warning', episode: 1, frame: 80, reason: 'the chunk boundary repeats one frame' },
    { code: 'action-lag', severity: 'warning', episode: 2, frame: 12, reason: 'the action trails the state by 120 ms' },
    { code: 'stall', severity: 'error', episode: 3, frame: 4, reason: 'the same position repeats for 2.0 s' },
    { code: 'skew', severity: 'warning', episode: 0, frame: null, reason: 'the streams arrive 80 ms apart' },
  ],
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('the data audit table', () => {
  it('keeps every finding code whole in a code chip and the reason in a wrapping column', async () => {
    await act(async () => root.render(<DataStation source={SOURCE} />));
    const codes = [...container.querySelectorAll('[data-audit-row] .data-audit-code code')].map((cell) => cell.textContent);
    expect(codes).toEqual(expect.arrayContaining(['chunk-seam', 'action-lag', 'stall', 'skew']));
    for (const cell of container.querySelectorAll('[data-audit-row] .data-audit-code code')) {
      expect(cell.textContent).not.toContain('…');
    }
    expect(container.querySelector('[data-audit-row="chunk-seam"] .data-audit-reason')?.textContent).toBe('the chunk boundary repeats one frame');
    expect(container.querySelector('table.data-audit-table[data-audit-table]')).not.toBeNull();
  });

  it('is styled so labels never wrap or ellipsize and the reason does', () => {
    const css = readFileSync(join(process.cwd(), 'src/renderer/src/stations/data/data.css'), 'utf8');
    const labels = /\.data-audit-code,\n\.data-audit-severity,\n\.data-audit-episode,\n\.data-audit-frame \{[\s\S]*?\n\}/.exec(css)?.[0] ?? '';
    expect(labels).toContain('white-space: nowrap');
    expect(labels).not.toContain('text-overflow');
    expect(css).toContain('.data-audit-col-code {\n  width: 148px;');
    expect(css).toMatch(/\.data-audit-reason \{[\s\S]*?white-space: normal;/);
  });
});
