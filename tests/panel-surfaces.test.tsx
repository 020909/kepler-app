// @vitest-environment jsdom
/**
 * The two panels that were built in the main process and drawn nowhere.
 *
 * The content is not retyped here. Both components ask a stub of the bridge for an answer, and the
 * answers in this file were produced by calling the real modules over the fixtures the capture
 * photographs — `scripts/attribution-fixture.mjs` wrote the step logs, and the physical pair is two
 * models the repository commits. So a test that passes says the component places what the module
 * decided, and a change to either side breaks it.
 *
 * Both components are asserted in their empty state too, because an empty state that reads as a
 * result is exactly the failure a panel with no data can produce.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readAttribution, readPhysicalDiff } from '../src/main/ipc/panels.ts';
import { AttributionPanel } from '../src/renderer/src/stations/compare/AttributionPanelView.tsx';
import { PhysicalDiffPanel } from '../src/renderer/src/stations/code/PhysicalDiffPanel.tsx';
import type { AttributionAnswer, PhysicalRequest } from '../src/shared/panels.ts';
import type { PhysicalDiffResult } from '../src/main/code/physical-diff.ts';
import path from 'node:path';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROOT = path.resolve(import.meta.dirname, '..');
const FIXTURE = path.join(ROOT, 'fixtures', 'attribution');

/** The window's bridge, minus everything a panel does not call. */
function stub(bridge: Record<string, unknown>): void {
  (window as unknown as { kepler: Record<string, unknown> }).kepler = bridge;
}

describe('the attribution panel', () => {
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

  it('draws the ranked causes, the marker and the verdict the module computed', async () => {
    const answer = await readAttribution({
      failed: path.join(FIXTURE, 'failed.jsonl'),
      baseline: path.join(FIXTURE, 'baseline.jsonl'),
      ablations: path.join(FIXTURE, 'ablations.json'),
    });
    expect(answer.ok).toBe(true);
    stub({ attributionPanel: async (): Promise<AttributionAnswer> => answer });
    await act(async () => {
      root.render(<AttributionPanel request={{ failed: 'a.jsonl', baseline: 'b.jsonl' }} />);
    });

    const section = container.querySelector('[data-attribution="ranked"]');
    expect(section, 'the panel did not draw a ranking').not.toBeNull();
    expect(container.querySelectorAll('.attribution-cause')).toHaveLength(2);
    expect(container.querySelector('[data-attribution-marker]')?.textContent).toContain('t=1.200 s');
    expect(container.querySelector('[data-attribution-verdict="cause"]')?.textContent).toContain('one factor is ranked');
    // Every cause names the frame and the joint it can be opened from.
    expect(container.querySelectorAll('[data-evidence="frame"]')).toHaveLength(2);
    expect(container.querySelectorAll('[data-evidence="joint"]')).toHaveLength(2);
  });

  it('draws the missing artifact and says what to name when nothing is named', async () => {
    const empty = await readAttribution({});
    const missing = await readAttribution({ failed: path.join(FIXTURE, 'failed.jsonl'), baseline: '/nowhere/never.jsonl' });
    stub({
      attributionPanel: async (request: { baseline?: string | null }): Promise<AttributionAnswer> =>
        request.baseline === '/nowhere/never.jsonl' ? missing : empty,
    });
    await act(async () => {
      root.render(<AttributionPanel request={null} />);
    });
    expect(container.querySelector('[data-attribution="empty"]')).not.toBeNull();
    expect(container.querySelector('[data-attribution-empty]')?.textContent).toContain('No passing baseline');
    expect(container.querySelector('.attribution-cause')).toBeNull();

    await act(async () => {
      root.render(<AttributionPanel request={{ failed: 'a.jsonl', baseline: '/nowhere/never.jsonl' }} />);
    });
    expect(container.querySelector('[data-attribution="error"]')).not.toBeNull();
    expect(container.querySelector('[data-attribution-error]')?.textContent).toContain('never.jsonl');
  });
});

describe('the physical diff panel', () => {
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

  const request: PhysicalRequest = {
    file: 'models/gripper.xml',
    before: path.join(ROOT, 'fixtures', 'lies', 'self-collision-zero', 'robot.xml'),
    after: path.join(ROOT, 'fixtures', 'lies', 'self-collision-clear', 'robot.xml'),
  };

  it('draws one row per physical change beside the source lines', async () => {
    const result = await readPhysicalDiff(request);
    expect(result.ok).toBe(true);
    stub({ physicalDiff: async (): Promise<PhysicalDiffResult> => result });
    await act(async () => {
      root.render(<PhysicalDiffPanel request={request} />);
    });

    expect(container.querySelector('[data-physical="diff"]')).not.toBeNull();
    const rows = container.querySelectorAll('[data-physical-row]');
    expect(rows).toHaveLength(2);
    expect(rows[0]?.getAttribute('data-physical-row')).toBe('frame');
    expect(container.querySelector('.physical-diff')?.textContent).toContain('-');
    expect(container.querySelector('[data-physical-file]')?.textContent).toContain('models/gripper.xml');
    expect(container.querySelectorAll('[data-physical-assumptions] li').length).toBeGreaterThan(0);
  });

  it('says what to open instead of drawing an empty table', async () => {
    stub({});
    await act(async () => {
      root.render(<PhysicalDiffPanel request={null} />);
    });
    expect(container.querySelector('[data-physical="absent"]')).not.toBeNull();
    expect(container.querySelector('[data-physical-empty]')?.textContent).toContain('No model change is open');
    expect(container.querySelector('[data-physical-row]')).toBeNull();
  });

  it('prints the refusal rather than a table when a side would not read', async () => {
    stub({ physicalDiff: async (): Promise<PhysicalDiffResult> => ({ ok: false, sentence: 'gone.xml is not readable' }) });
    await act(async () => {
      root.render(<PhysicalDiffPanel request={request} />);
    });
    expect(container.querySelector('[data-physical="refused"]')).not.toBeNull();
    expect(container.querySelector('[data-physical-refused]')?.textContent).toContain('gone.xml');
  });
});
