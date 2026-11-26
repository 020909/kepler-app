import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TrialPanel } from '../src/renderer/src/stations/compare/TrialPanel.tsx';
import { TRIAL_EVENT } from '../src/renderer/src/state/keys.ts';
import { countsOf, trialLine, verdictOf, type TrialRow, type TrialReport } from '../src/shared/trial.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function row(id: string, candidate: boolean | null, baseline: boolean | null): TrialRow {
  return {
    state: { id, label: `state ${id}` },
    cells: [
      { arm: 'candidate', success: candidate },
      { arm: 'baseline', success: baseline },
    ],
  };
}

function report(rows: TrialRow[]): TrialReport {
  const counts = countsOf(rows);
  return {
    sample: 'libero',
    rows,
    counts,
    verdict: verdictOf(counts),
    line: trialLine(rows, counts),
    plan: [],
    refusal: null,
  };
}

let host: HTMLDivElement;
let root: Root | null = null;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host.remove();
  delete (window as unknown as { kepler?: unknown }).kepler;
});

async function settle(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
}

const ARMS = { candidate: 'cand.json', baseline: 'base.json' };

async function openWith(next: TrialReport | null, request = { root: '/tmp/ds' as string | null, sample: 'libero', arms: ARMS as { candidate: string; baseline: string } | null }): Promise<void> {
  if (next !== null) (window as unknown as { kepler: unknown }).kepler = { trial: async () => next };
  root = createRoot(host);
  act(() => root?.render(<TrialPanel request={request} />));
  await settle();
  act(() => {
    window.dispatchEvent(new CustomEvent(TRIAL_EVENT));
  });
  await settle();
}

describe('the paired trial column', () => {
  it('draws one row per state with both cells, and names the arms only once a row is scored', async () => {
    await openWith(report([row('0', true, false), row('1', true, null)]));

    expect(host.querySelector('[data-trial]')?.getAttribute('data-trial')).toBe('paired');
    const scored = host.querySelector('[data-trial-row="0"]');
    expect(scored?.getAttribute('data-revealed')).toBe('true');
    expect(scored?.querySelector('[data-cell="candidate"]')?.getAttribute('data-label')).toBe('cand');
    expect(scored?.querySelector('[data-cell="baseline"]')?.getAttribute('data-label')).toBe('base');

    /** A row with one arm unscored wears its letters: the label cannot be known before the score. */
    const half = host.querySelector('[data-trial-row="1"]');
    expect(half?.getAttribute('data-half')).toBe('true');
    expect(half?.getAttribute('data-revealed')).toBe('false');
    expect(half?.querySelector('[data-cell="candidate"]')?.getAttribute('data-label')).toBe('A');
    expect(half?.querySelector('[data-cell="baseline"]')?.getAttribute('data-label')).toBe('B');
  });

  it('prints the head line and the paired counts', async () => {
    await openWith(report([row('0', true, false), row('1', false, false)]));
    expect(host.querySelector('[data-trial-line]')?.textContent).toContain('2 of 2');
    expect(host.querySelector('[data-trial-foot]')?.textContent).toContain('1 candidate only');
    expect(host.querySelector('[data-trial-foot]')?.textContent).toContain('1 neither');
  });

  it('says the arms did not differ when nothing was discordant', async () => {
    await openWith(report([row('0', true, true), row('1', false, false)]));
    expect(host.querySelector('[data-trial-verdict]')?.getAttribute('data-trial-verdict')).toBe('none');
    expect(host.querySelector('[data-trial-verdict]')?.textContent).toContain('no disagreement');
  });

  it('says so when there is no pair of arms to run', async () => {
    await openWith(null, { root: '/tmp/ds', sample: 'libero', arms: null });
    expect(host.querySelector('[data-trial-line]')?.textContent).toContain('fewer than two scored attempts');
  });

  it('says so when nothing is open at all', async () => {
    await openWith(null, { root: null, sample: 'none', arms: null });
    expect(host.querySelector('[data-trial-line]')?.textContent).toBe('no dataset is open, so there are no two arms to pair');
  });
});
