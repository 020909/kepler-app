// @vitest-environment jsdom
/**
 * The panel: four rows, their counts, and the unknowns behind a disclosure.
 *
 * The bridge is the only stub. A component that needs a project or a run to render would fail the
 * empty case, which is the case a first launch actually sees.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BuiltinModelsPanel } from '../src/renderer/src/stations/code/BuiltinModelsPanel.tsx';
import type { BuiltinModelsView } from '../src/shared/embodiment-builtins.ts';
import type { SimulateResult } from '../src/shared/mujoco.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const VIEW: BuiltinModelsView = {
  root: '/lab/menagerie',
  sentence: '2 published models at /lab/menagerie',
  models: [
    {
      id: 'panda', label: 'Franka Emika Panda', kind: 'arm', links: 12, joints: 11, channels: 8,
      capabilities: ['simulate', 'render needs a window server', 'no GPU'],
      unsupported: [{ feature: 'tendon', reason: 'no representation', line: 252 }],
    },
    {
      id: 'crazyflie', label: 'Bitcraze Crazyflie 2', kind: 'drone', links: 2, joints: 1, channels: 4,
      capabilities: ['simulate', 'render needs a window server', 'no GPU'],
      unsupported: [],
    },
  ],
};

describe('the published models panel', () => {
  let container: HTMLDivElement;
  let root: Root;
  let builtins: ReturnType<typeof vi.fn>;
  let simulate: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    builtins = vi.fn(async () => VIEW);
    simulate = vi.fn(async (request: { id: string }): Promise<SimulateResult> => ({
      ok: true, id: request.id, frames: 300, contacts: 12, hash: 'abcdef0123456789', ms: 1234, steps: 5000, rate: 4000,
      logPath: '/tmp/log.jsonl', logBytes: 100, truncated: false, finalQpos: [0], tool: [0, 0, 0], sentence: 'ran',
    }));
    (window as unknown as { kepler: unknown }).kepler = { embodimentBuiltins: builtins, simulateModel: simulate };
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete (window as unknown as { kepler?: unknown }).kepler;
  });

  const settle = async (): Promise<void> => {
    await act(async () => { await Promise.resolve(); });
  };

  it('renders each model with its counts and opens its unknowns', async () => {
    await act(async () => root.render(<BuiltinModelsPanel />));
    await settle();
    const panda = container.querySelector('[data-builtin-model="panda"]');
    expect(panda?.textContent).toContain('Franka Emika Panda');
    expect(panda?.textContent).toContain('12 links');
    expect(panda?.textContent).toContain('simulate');
    expect(panda?.textContent).toContain('no GPU');
    expect(panda?.textContent).toContain('1 unknowns');
    expect(panda?.querySelector('.bm-unknown-feature')?.textContent).toBe('tendon');
    expect(container.querySelector('[data-builtin-model="crazyflie"]')?.textContent).toContain('No unknowns');
  });


  it('runs one model for ten seconds and prints the frame, contact and hash line', async () => {
    await act(async () => root.render(<BuiltinModelsPanel />));
    await settle();
    const button = container.querySelector('[data-builtin-simulate="panda"]') as HTMLButtonElement;
    expect(button.textContent).toBe('Simulate 10 s');
    await act(async () => button.click());
    await settle();
    expect(simulate).toHaveBeenCalledWith({ id: 'panda' });
    const line = container.querySelector('[data-builtin-result="panda"]');
    expect(line?.textContent).toContain('300 frames');
    expect(line?.textContent).toContain('12 contacts');
    expect(line?.textContent).toContain('abcdef0123456789');
    expect(line?.textContent).toContain('1234 ms');
  });


  it('shows a refusal when the run rejects instead of losing the click', async () => {
    simulate.mockRejectedValueOnce(new Error('the worker died'));
    await act(async () => root.render(<BuiltinModelsPanel />));
    await settle();
    await act(async () => (container.querySelector('[data-builtin-simulate="panda"]') as HTMLButtonElement).click());
    await settle();
    expect(container.querySelector('[data-builtin-result="failed"]')?.textContent).toContain('the worker died');
  });

  it('lists the models without a run button when the bridge has no simulator call', async () => {
    (window as unknown as { kepler: unknown }).kepler = { embodimentBuiltins: builtins };
    await act(async () => root.render(<BuiltinModelsPanel />));
    await settle();
    expect(container.querySelector('[data-builtin-model="panda"]')).not.toBeNull();
    expect(container.querySelector('[data-builtin-simulate]')).toBeNull();
  });

  it('shows the sentence when the cache is empty, not a zero-row table', async () => {
    builtins.mockResolvedValue({ models: [], root: '/lab/none', sentence: 'No published models at /lab/none. Run pnpm conformance.' });
    await act(async () => root.render(<BuiltinModelsPanel />));
    await settle();
    expect(container.querySelector('[data-builtin-empty]')?.textContent).toContain('No published models at /lab/none');
  });

  it('renders nothing when the bridge has no such call', async () => {
    (window as unknown as { kepler: unknown }).kepler = {};
    await act(async () => root.render(<BuiltinModelsPanel />));
    await settle();
    expect(container.textContent).toBe('');
  });
});