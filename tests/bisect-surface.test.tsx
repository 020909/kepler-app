import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BisectPanel } from '../src/renderer/src/stations/compare/BisectPanel.tsx';
import { BISECT_EVENT } from '../src/renderer/src/state/keys.ts';
import { bisectOf, type BisectMember, type BisectReport } from '../src/shared/bisect.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function member(label: string, successes: readonly (boolean | null)[]): BisectMember {
  return {
    label,
    file: `${label}.json`,
    episodes: successes.map((success, episode) => ({ episode, success, rollouts: 1 })),
  };
}

/** Two members whose pairing holds and whose third episode flips. */
const FLIPPED: BisectReport = bisectOf([member('r3.1', [true, true, true, false]), member('r3.2', [true, true, false, false])]);
/** The same two members with an episode that breaks the pairing. */
const BROKEN: BisectReport = bisectOf([member('r3.1', [true, true]), member('r3.2', [true])]);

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

/** Mount closed, then press the key the shell binds, which is how a person opens the column. */
const REQUEST = {
  root: '/tmp/run',
  members: [
    { label: 'r3.1', file: 'outputs/eval/before.json' },
    { label: 'r3.2', file: 'outputs/eval/after.json' },
  ],
};

async function openWith(report: BisectReport | null): Promise<void> {
  if (report !== null) {
    (window as unknown as { kepler: unknown }).kepler = { bisect: async () => report };
  }
  root = createRoot(host);
  act(() => root?.render(<BisectPanel request={REQUEST} />));
  await settle();
  expect(host.querySelector('[data-bisect]')).toBeNull();
  act(() => {
    window.dispatchEvent(new CustomEvent(BISECT_EVENT));
  });
  await settle();
}

describe('the bisect column', () => {
  it('stays closed until the key opens it', async () => {
    root = createRoot(host);
    act(() => root?.render(<BisectPanel request={REQUEST} />));
    expect(host.querySelector('[data-bisect]')).toBeNull();
  });

  it('names the pair that flipped and draws one row per episode with the rule at the boundary', async () => {
    await openWith(FLIPPED);

    expect(host.querySelector('[data-bisect]')?.getAttribute('data-bisect')).toBe('flipped');
    expect(host.querySelector('[data-bisect-line]')?.textContent).toBe('flipped between r3.1 and r3.2 \u00b7 1 episode');
    const rows = [...host.querySelectorAll('[data-bisect-row]')];
    expect(rows.map((row) => row.getAttribute('data-bisect-row'))).toEqual(['0', '1', '2', '3']);
    expect(rows.map((row) => row.getAttribute('data-flipped'))).toEqual(['false', 'false', 'true', 'false']);
    expect(rows[2]?.className).toContain('is-boundary');
    expect(host.querySelector('[data-bisect-pairing]')?.getAttribute('data-bisect-pairing')).toBe('paired');
  });

  it('prints the pairing refusal instead of a boundary when the members do not line up', async () => {
    await openWith(BROKEN);

    expect(host.querySelector('[data-bisect]')?.getAttribute('data-bisect')).toBe('no-flip');
    expect(host.querySelector('[data-bisect-line]')?.textContent).toContain('the pairing does not hold');
    expect(host.querySelector('[data-bisect-pairing]')?.getAttribute('data-bisect-pairing')).toBe('broken');
    expect(host.querySelectorAll('[data-bisect-row]')).toHaveLength(2);
  });

  it('says so when this build cannot read a bisect', async () => {
    await openWith(null);
    expect(host.querySelector('[data-bisect-line]')?.textContent).toBe('this build cannot read a bisect');
  });

  it('says there is nothing to bisect when the record holds no scored attempt', async () => {
    root = createRoot(host);
    act(() => root?.render(<BisectPanel request={{ root: null, members: [] }} />));
    await settle();
    act(() => {
      window.dispatchEvent(new CustomEvent(BISECT_EVENT));
    });
    await settle();
    expect(host.querySelector('[data-bisect-line]')?.textContent).toContain('nothing to bisect');
    expect(host.querySelectorAll('[data-bisect-row]')).toHaveLength(0);
  });

  it('refuses to call one scored attempt a bisect', async () => {
    root = createRoot(host);
    act(() => root?.render(<BisectPanel request={{ root: '/tmp/run', members: [REQUEST.members[0]!] }} />));
    await settle();
    act(() => {
      window.dispatchEvent(new CustomEvent(BISECT_EVENT));
    });
    await settle();
    expect(host.querySelector('[data-bisect-line]')?.textContent).toContain('one scored attempt is not a bisect');
  });
});
