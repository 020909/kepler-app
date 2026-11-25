import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { staleLine, useInvalidation } from '../src/renderer/src/state/invalidation.ts';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import { ActionSurface } from '../src/renderer/src/stations/actions/ActionSurface.tsx';
import { ACTION_ENTRIES } from '../src/renderer/src/stations/actions/action-fixtures.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('a write invalidates what other surfaces were showing', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    useInvalidation.setState({ seq: 0, reason: null, at: null });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  async function settle(): Promise<void> {
    await act(async () => {
      for (let i = 0; i < 4; i += 1) await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  it('publishes one invalidation when a confirmed action wrote something', async () => {
    const onRun = vi.fn(async () => ({
      id: 'rescan-audit' as const,
      ok: true,
      wrote: ['/tmp/lab/audit.json'],
      summary: 'audit written',
      refusal: null,
    }));
    act(() => root.render(<ActionSurface entries={ACTION_ENTRIES} onRun={onRun} startOpen />));

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    await settle();

    const state = useInvalidation.getState();
    expect(state.seq).toBe(1);
    expect(state.reason).toContain('wrote a file');
    // And the receipt is printed from the record rather than assumed.
    expect(container.querySelector('[data-receipt="ok"]')?.textContent).toContain('audit.json');
  });

  it('invalidates nothing when the action wrote nothing', async () => {
    const onRun = vi.fn(async () => ({
      id: 'rescan-audit' as const,
      ok: true,
      wrote: [] as string[],
      summary: 'scanned, nothing written',
      refusal: null,
    }));
    act(() => root.render(<ActionSurface entries={ACTION_ENTRIES} onRun={onRun} startOpen />));
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    await settle();
    expect(useInvalidation.getState().seq).toBe(0);
  });

  it('never re-derives what the loop computed: it prints the loop\'s sentences', async () => {
    const recompute = vi.fn(async () => [
      {
        changed: 'exclusion' as const,
        stale: ['reference-view', 'claim-number'] as const,
        recomputed: [
          { id: 'reference-view' as const, sentence: '49 of 50 episodes: 1 episode excluded (#3 camera-stall)', value: null, ms: 0.4 },
          { id: 'claim-number' as const, sentence: 'the claim reads 67.4% over 49 episodes', value: null, ms: 0.2 },
        ],
        totalMs: 0.7,
        setRoot: '/tmp/lab/reference',
      },
    ]);
    const onRun = vi.fn(async () => ({
      id: 'exclude-episode' as const,
      ok: true,
      wrote: ['/tmp/lab/reference/exclusions.json'],
      summary: 'excluded episode 3',
      refusal: null,
    }));

    act(() =>
      root.render(
        <ActionSurface
          entries={[{ ...(ACTION_ENTRIES[0] as never), id: 'exclude-episode', invalidates: ['exclusion'] }]}
          onRun={onRun}
          recompute={recompute}
          startOpen
        />,
      ),
    );
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    await settle();

    // The fact came from the entry, not from a list in the surface.
    expect(recompute).toHaveBeenCalledWith(['exclusion']);
    const lines = [...container.querySelectorAll('.actions-recomputed-line')].map((row) => row.textContent);
    expect(lines).toEqual([
      '49 of 50 episodes: 1 episode excluded (#3 camera-stall)',
      'the claim reads 67.4% over 49 episodes',
    ]);
    expect(container.querySelector('[data-total-ms="0.7"]')?.textContent).toContain('refreshed in 0.7 ms');
  });

  it('says it is stale when it cannot recompute', () => {
    expect(staleLine(null)).toContain('cannot recompute what the last action changed');
    expect(staleLine('an exclusion wrote a row')).toContain('stale: an exclusion wrote a row');
    expect(staleLine('an exclusion wrote a row')).toContain('from before it');
  });
});
