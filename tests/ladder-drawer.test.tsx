import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LadderDrawer } from '../src/renderer/src/components/LadderDrawer.tsx';
import { commandFor } from '../src/renderer/src/state/keys.ts';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import type { LadderView, ReleaseGate, SuiteView, TaskSuite } from '../src/shared/suite.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SUITE: TaskSuite = {
  version: 1,
  id: 'pusht-core',
  suiteVersion: 'v3',
  name: 'pusht-core at v3',
  referenceSetRoot: 'blake3-9000',
  tasks: [
    { episode: 0, initial: 'aa11bb22', task: 'push the T block onto the target' },
    { episode: 1, initial: 'cc33dd44', task: null },
  ],
  policies: ['blake3-act-policy-654'],
  createdAt: '2026-11-25T10:00:00.000Z',
};

const VIEW: LadderView = {
  suite: SUITE,
  usable: true,
  absence: null,
  rungs: [
    {
      address: 'a1b2c3d4e5f60718',
      policy: 'blake3-act-policy-654',
      claimId: 'blake3-claim',
      writtenAt: '2026-11-25T09:30:00.000Z',
      interval: '65.4% [61.1%, 69.4%] · wilson-score',
      machine: 'lab-desk',
      machineAbsence: null,
      status: 'verified',
    },
    {
      address: 'ffee001122334455',
      policy: 'blake3-act-policy-612',
      claimId: 'blake3-claim-two',
      writtenAt: '2026-11-24T09:30:00.000Z',
      interval: null,
      machine: null,
      machineAbsence: 'this entry carries no rig record, so the machine the number was measured on is not part of it',
      status: 'verified',
    },
  ],
  gate: null,
  gateAbsence: null,
};

const REFUSED: ReleaseGate = {
  version: 1,
  at: '2026-11-25T12:00:00.000Z',
  suite: { id: 'pusht-core', suiteVersion: 'v3', referenceSetRoot: 'blake3-9000' },
  ok: false,
  lines: [
    'suite    pusht-core@v3',
    'root     blake3-9000',
    'policies 0 of 1 have a verified claim over this set',
    'release  refused: no claim in this registry names policy blake3-act-policy-654, so there is nothing to verify it with',
  ],
  refusals: [
    {
      policy: 'blake3-act-policy-654',
      reason: 'no-claim',
      sentence: 'no claim in this registry names policy blake3-act-policy-654, so there is nothing to verify it with',
    },
  ],
};

async function settle(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

function install(bridge: unknown): void {
  (window as unknown as { kepler: unknown }).kepler = bridge;
}

describe('the ladder drawer', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    useKeplerStore.setState({ ladderOpen: true });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    useKeplerStore.setState({ ladderOpen: false });
    delete (window as unknown as { kepler?: unknown }).kepler;
  });

  it('opens on Cmd Shift L, toggling so the same key leaves it', () => {
    expect(
      commandFor({ key: 'l', metaKey: true, shiftKey: true }, { station: 'code', tempo: 'take', typing: false }),
    ).toEqual({ kind: 'ladder' });
    useKeplerStore.getState().setLadderOpen(!useKeplerStore.getState().ladderOpen);
    expect(useKeplerStore.getState().ladderOpen).toBe(false);
  });

  it('reads the suites and then the chosen ladder over the live channel', async () => {
    const suiteList = vi.fn(async () => ({ suites: [{ suite: SUITE, usable: true, absence: null }], unreadable: [] }));
    const ladder = vi.fn(async () => VIEW);
    install({ suiteList, ladder });
    await act(async () => {
      root.render(<LadderDrawer />);
    });
    await settle();

    expect(suiteList).toHaveBeenCalledTimes(1);
    expect(ladder).toHaveBeenCalledWith({ id: 'pusht-core', suiteVersion: 'v3' });
    expect(container.querySelector('[data-ladder-summary]')?.textContent).toBe(
      'pusht-core@v3 · 2 claims over this set',
    );
    expect(container.querySelector('[data-ladder-root]')?.textContent).toBe('reference set blake3-9000');
    expect(container.querySelectorAll('[data-ladder-task]')).toHaveLength(2);
    expect(container.querySelector('[data-ladder-task="1"]')?.textContent).toContain(
      'no task recorded for this episode',
    );
  });

  it('prints the interval and the machine of each rung, and the absence when there is none', async () => {
    install({
      suiteList: vi.fn(async () => ({ suites: [{ suite: SUITE, usable: true, absence: null }], unreadable: [] })),
      ladder: vi.fn(async () => VIEW),
    });
    await act(async () => {
      root.render(<LadderDrawer />);
    });
    await settle();

    const rungs = [...container.querySelectorAll('[data-ladder-rung]')].map((row) => row.textContent ?? '');
    expect(rungs[0]).toContain('25 Nov 2026');
    expect(rungs[0]).toContain('65.4% [61.1%, 69.4%] · wilson-score');
    expect(rungs[0]).toContain('lab-desk');
    expect(rungs[1]).toContain('no interval: this claim carries no number');
    expect(rungs[1]).toContain('this entry carries no rig record');
  });

  it('says the profile holds no suite rather than drawing an empty ladder', async () => {
    install({ suiteList: vi.fn(async () => ({ suites: [], unreadable: [] })), ladder: vi.fn() });
    await act(async () => {
      root.render(<LadderDrawer />);
    });
    await settle();
    expect(container.querySelector('[data-ladder-summary]')?.textContent).toContain('this profile holds no task suite');
    expect(container.querySelector('[data-ladder]')?.getAttribute('data-ladder')).toBe('absent');
  });

  it('says the build exposes no suites rather than showing a ladder with no rows', async () => {
    install({});
    await act(async () => {
      root.render(<LadderDrawer />);
    });
    await settle();
    expect(container.querySelector('[data-ladder-summary]')?.textContent).toBe(
      'nothing was read: this build exposes no task suites',
    );
  });

  it('gate: the press reaches the live channel and prints the verdict it answers, refusals named', async () => {
    const gateRelease = vi.fn(async () => REFUSED);
    install({
      suiteList: vi.fn(async () => ({ suites: [{ suite: SUITE, usable: true, absence: null }], unreadable: [] })),
      ladder: vi.fn(async () => VIEW),
      gateRelease,
    });
    await act(async () => {
      root.render(<LadderDrawer />);
    });
    await settle();

    await act(async () => {
      (container.querySelector('[data-ladder-press-gate]') as HTMLButtonElement).click();
    });
    await settle();

    expect(gateRelease).toHaveBeenCalledWith({ id: 'pusht-core', suiteVersion: 'v3' });
    expect(container.querySelector('[data-ladder-gate]')?.getAttribute('data-gate-ok')).toBe('no');
    const lines = [...container.querySelectorAll('[data-ladder-gate-line]')].map((row) => row.textContent);
    expect(lines).toEqual(REFUSED.lines);
    expect(container.querySelector('[data-ladder-gate-refusal="blake3-act-policy-654"]')?.textContent).toContain(
      'no claim in this registry names policy blake3-act-policy-654',
    );
  });

  it('shows the verdict already recorded for this version when nobody has pressed the gate this session', async () => {
    install({
      suiteList: vi.fn(async () => ({ suites: [{ suite: SUITE, usable: true, absence: null }], unreadable: [] })),
      ladder: vi.fn(async () => ({ ...VIEW, gate: REFUSED })),
    });
    await act(async () => {
      root.render(<LadderDrawer />);
    });
    await settle();
    expect(container.querySelector('[data-ladder-gate]')?.getAttribute('data-ladder-gate')).toBe('recorded');
    expect(container.querySelector('[data-ladder-gate]')?.getAttribute('data-gate-ok')).toBe('no');
  });

  it('writes a suite from a folder a person chose, then reads the ladder over it', async () => {
    const written: SuiteView = { suite: SUITE, usable: true, absence: null };
    const suiteFromDataset = vi.fn(async () => written);
    const openFolder = vi.fn(async () => '/lab/lerobot/pusht');
    install({
      suiteList: vi.fn(async () => ({ suites: [], unreadable: [] })),
      ladder: vi.fn(async () => VIEW),
      openFolder,
      suiteFromDataset,
    });
    await act(async () => {
      root.render(<LadderDrawer />);
    });
    await settle();

    await act(async () => {
      (container.querySelector('[data-ladder-write]') as HTMLButtonElement).click();
    });
    await settle();

    expect(openFolder).toHaveBeenCalledTimes(1);
    expect(suiteFromDataset).toHaveBeenCalledWith('/lab/lerobot/pusht');
    expect(container.querySelector('[data-ladder-root]')?.textContent).toBe('reference set blake3-9000');
  });

  it('adds a policy to the release list and saves the suite back', async () => {
    /** The suite the profile holds, which the save replaces: the drawer reads it back after saving. */
    let stored: TaskSuite = SUITE;
    const saveSuite = vi.fn(async (next: TaskSuite) => {
      stored = next;
      return { suite: next, usable: true, absence: null };
    });
    install({
      suiteList: vi.fn(async () => ({ suites: [{ suite: stored, usable: true, absence: null }], unreadable: [] })),
      ladder: vi.fn(async () => ({ ...VIEW, suite: stored })),
      saveSuite,
    });
    await act(async () => {
      root.render(<LadderDrawer />);
    });
    await settle();

    const field = container.querySelector('[name="ladder-policy"]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    await act(async () => {
      setter?.call(field, 'blake3-act-policy-612');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      (container.querySelector('[data-ladder-add-policy]') as HTMLButtonElement).click();
    });
    await settle();

    expect(saveSuite).toHaveBeenCalledTimes(1);
    const saved = saveSuite.mock.calls[0]?.[0] as TaskSuite;
    expect(saved.policies).toEqual(['blake3-act-policy-654', 'blake3-act-policy-612']);
    expect(container.querySelectorAll('[data-ladder-policy]')).toHaveLength(2);
  });
});
