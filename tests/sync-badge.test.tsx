import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { contractFrom } from '../src/shared/sync.ts';

/**
 * The badge a person reads at the top of the episode station: which of the three things is true
 * about this dataset's simultaneity, and which stream decided it.
 *
 * The contracts here are built by the shared function from the evidence it takes, not hand-written
 * objects, so a badge that renders what the contract says is what is being tested — the weakest
 * stream deciding, `assumed` carrying no number, and a refusal printed rather than an empty space.
 */
const { SyncBadge } = await import('../src/renderer/src/stations/episode/SyncBadge.tsx');

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROOT = '/lab/kepler-sync-dataset';

describe('the simultaneity badge', () => {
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
    delete (window as unknown as { kepler?: unknown }).kepler;
  });

  const render = async (): Promise<void> => {
    await act(async () => {
      root.render(<SyncBadge root={ROOT} />);
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
  };

  const bridge = (contract: unknown): ReturnType<typeof vi.fn> => {
    const read = vi.fn(async () => contract);
    (window as unknown as { kepler: unknown }).kepler = { syncContract: read };
    return read;
  };

  it('prints the worst gap when both streams were stamped', async () => {
    const read = bridge(
      contractFrom({
        videoStamps: [0, 0.0334, 0.0702],
        telemetryStamps: [0, 0.0365, 0.0702],
        sharedIndex: true,
        fps: 30,
      }),
    );
    await render();
    expect(read).toHaveBeenCalledWith(ROOT);
    const badge = container.querySelector('[data-sync-basis]');
    expect(badge?.getAttribute('data-sync-basis')).toBe('measured');
    expect(badge?.textContent).toContain('sync measured · worst 3.1 ms');
    expect(container.querySelector('[data-sync-deciding-stream]')).toBeNull();
  });

  it('says assumed, names the picture as the reason, and prints no number', async () => {
    bridge(contractFrom({ videoStamps: null, telemetryStamps: [0, 0.0334], sharedIndex: true, fps: 30 }));
    await render();
    const badge = container.querySelector('[data-sync-basis]');
    expect(badge?.getAttribute('data-sync-basis')).toBe('assumed');
    expect(badge?.textContent).toContain('sync assumed · shared frame index');
    expect(badge?.textContent).not.toMatch(/\d\s*ms/);
    expect(container.querySelector('[data-sync-deciding-stream]')?.textContent).toContain('video');
  });

  it('says skew unknown when the dataset carries neither stamps nor a shared index', async () => {
    bridge(contractFrom({ videoStamps: null, telemetryStamps: null, sharedIndex: false, fps: null }));
    await render();
    const badge = container.querySelector('[data-sync-basis]');
    expect(badge?.getAttribute('data-sync-basis')).toBe('unknown');
    expect(badge?.textContent).toContain('skew unknown');
  });

  it('prints a refusal instead of an empty space when the folder is not a dataset', async () => {
    const read = vi.fn(async () => {
      throw new Error(`no dataset could be read at ${ROOT}, so there is no simultaneity contract to state`);
    });
    (window as unknown as { kepler: unknown }).kepler = { syncContract: read };
    await render();
    const badge = container.querySelector('[data-sync-basis]');
    expect(badge?.getAttribute('data-sync-basis')).toBe('unread');
    expect(badge?.textContent).toContain('no dataset could be read');
  });
});
