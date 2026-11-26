/**
 * The run bar as a surface: a pasted line, the argv it composes, and the attempt it creates.
 *
 * The bridge is stubbed, so this holds the surface's own promises — that the command printed is
 * the argv handed to the launcher, that a run is two acts, and that the exit code shown is the
 * one the record reported rather than one the surface guessed.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AttemptRecord } from '../src/shared/attempt.ts';

const { RunBar } = await import('../src/renderer/src/stations/train/RunBar.tsx');

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function record(overrides: Partial<AttemptRecord> = {}): AttemptRecord {
  return {
    id: 'lerobot-train-abc',
    state: 'running',
    plan: {
      attemptId: 'lerobot-train-abc',
      argv: ['lerobot-train', '--policy.type', 'diffusion', 'steps=20000'],
      cwd: '/lab',
      configFile: '',
    },
    startedAt: 1_700_000_000_000,
    exitCode: null,
    refusal: null,
    lines: 0,
    take: null,
    attachments: { billKey: null, expectationIds: null },
    note: null,
    uses: { dataset: null, checkpoint: null, policy: null, absence: [] },
    recordedAt: '2025-11-25T13:58:11.000Z',
    endedAt: null,
    ...overrides,
  };
}

let container: HTMLDivElement;
let root: Root;

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
}

async function mount(hash: string): Promise<void> {
  window.location.hash = hash;
  await act(async () => {
    root.render(<RunBar />);
  });
  await settle();
}

function text(selector: string): string | null {
  return container.querySelector(selector)?.textContent ?? null;
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  window.location.hash = '';
  (window as unknown as { kepler: unknown }).kepler = undefined;
});

describe('the run bar', () => {
  it('composes the pasted line and its settings, and prints the argv it would run', async () => {
    await mount('#run=python%20train.py%20task%3Dpusht&set=seed%3D1000&cwd=%2Flab');

    expect(container.querySelector('[data-runbar]')?.getAttribute('data-runbar')).toBe('composing');
    expect(container.querySelector('[data-runbar-framework]')?.getAttribute('data-runbar-framework')).toBe('hydra');
    expect(text('[data-runbar-argv]')).toBe('python train.py task=pusht seed=1000');
    expect(text('[data-runbar-cwd]')).toBe('in /lab');
    expect(text('[data-runbar-attempt]')).toBe('no attempt yet: the command above has not run');
  });

  it('says it is draccus for a lerobot-train line, and composes its settings as flags', async () => {
    await mount('#run=lerobot-train%20--policy.type%20diffusion&set=steps%3D20000');
    expect(container.querySelector('[data-runbar-framework]')?.getAttribute('data-runbar-framework')).toBe('draccus');
    expect(text('[data-runbar-argv]')).toBe('lerobot-train --policy.type diffusion --steps 20000');
  });

  it('refuses settings on a plain command, and will not run it', async () => {
    await mount('#run=lerobot-train&set=steps%3D20000');

    expect(text('[data-runbar-refusal]')).toMatch(/no framework to compose/);
    expect(text('[data-runbar-argv]')).toBe('nothing composed');
    const start = container.querySelector('[data-runbar-start]') as HTMLButtonElement;
    expect(start.disabled).toBe(true);
  });

  it('runs in two acts and hands the launcher exactly the printed argv', async () => {
    const launch = vi.fn(async (plan: { argv: readonly string[]; attemptId: string }) => record({ id: plan.attemptId }));
    (window as unknown as { kepler: unknown }).kepler = { launch };
    await mount('#run=lerobot-train%20--policy.type%20diffusion&set=steps%3D20000&cwd=%2Flab');

    const start = container.querySelector('[data-runbar-start]') as HTMLButtonElement;
    await act(async () => {
      start.click();
    });
    expect(launch).not.toHaveBeenCalled();
    expect(text('[data-runbar-confirm]')).toMatch(/confirm: this creates an attempt/);

    const confirm = container.querySelector('[data-runbar-confirm-start]') as HTMLButtonElement;
    await act(async () => {
      confirm.click();
    });
    await settle();

    expect(launch).toHaveBeenCalledTimes(1);
    const plan = launch.mock.calls[0]![0];
    expect(plan.argv).toEqual(['lerobot-train', '--policy.type', 'diffusion', '--steps', '20000']);
    expect(text('[data-runbar-argv]')).toBe('lerobot-train --policy.type diffusion --steps 20000');
    expect(text('[data-runbar-attempt]')).toContain('attempt lerobot-train-');
  });

  it('shows the exit code the record reports, not one it predicted', async () => {
    const launch = vi.fn(async (plan: { argv: readonly string[]; attemptId: string }) => record({ id: plan.attemptId }));
    const attempt = vi.fn(async () => record({ id: 'lerobot-train-abc', state: 'exited', exitCode: 2 }));
    (window as unknown as { kepler: unknown }).kepler = { launch, attempt };
    await mount('#run=lerobot-train%20--policy.type%20diffusion&set=steps%3D20000');

    await act(async () => {
      (container.querySelector('[data-runbar-start]') as HTMLButtonElement).click();
    });
    await act(async () => {
      (container.querySelector('[data-runbar-confirm-start]') as HTMLButtonElement).click();
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 700));
    });

    expect(attempt).toHaveBeenCalled();
    expect(text('[data-runbar-attempt]')).toContain('exit 2');
  });

  it('says a build with no launcher has not started anything', async () => {
    await mount('#run=lerobot-train');
    await act(async () => {
      (container.querySelector('[data-runbar-start]') as HTMLButtonElement).click();
    });
    await act(async () => {
      (container.querySelector('[data-runbar-confirm-start]') as HTMLButtonElement).click();
    });
    await settle();

    expect(text('[data-runbar-refusal]')).toMatch(/no launcher/);
    expect(text('[data-runbar-attempt]')).toBe('no attempt yet: the command above has not run');
  });
});
