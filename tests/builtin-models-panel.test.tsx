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

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const VIEW: BuiltinModelsView = {
  root: '/lab/menagerie',
  sentence: '2 published models at /lab/menagerie',
  models: [
    {
      id: 'mjcf-panda', label: 'Franka Emika Panda', kind: 'arm', links: 12, joints: 11, channels: 8,
      unsupported: [{ feature: 'tendon', reason: 'no representation', line: 252 }],
    },
    {
      id: 'mjcf-crazyflie', label: 'Bitcraze Crazyflie 2', kind: 'drone', links: 2, joints: 1, channels: 4,
      unsupported: [],
    },
  ],
};

describe('the published models panel', () => {
  let container: HTMLDivElement;
  let root: Root;
  let builtins: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    builtins = vi.fn(async () => VIEW);
    (window as unknown as { kepler: unknown }).kepler = { embodimentBuiltins: builtins };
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
    const panda = container.querySelector('[data-builtin-model="mjcf-panda"]');
    expect(panda?.textContent).toContain('Franka Emika Panda');
    expect(panda?.textContent).toContain('12 links');
    expect(panda?.textContent).toContain('1 unknowns');
    expect(panda?.querySelector('.bm-unknown-feature')?.textContent).toBe('tendon');
    expect(container.querySelector('[data-builtin-model="mjcf-crazyflie"]')?.textContent).toContain('No unknowns');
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
