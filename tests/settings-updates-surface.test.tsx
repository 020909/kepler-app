// @vitest-environment jsdom
/**
 * The update row lives in Settings, and Settings is opened from the rail or the Kepler menu.
 *
 * This file holds the two things the drill found missing before it could be run: the row is mounted
 * on a surface a person can reach without a terminal, and the sentence the packaged app's channel
 * produced is the sentence the row prints, unaltered. `offline` reading as `up to date` is the defect
 * the whole update path is built to avoid, so the assertion compares against the check's own words
 * rather than a retyped string.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CredentialsPanel } from '../src/renderer/src/components/CredentialsPanel.tsx';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('the update row in Settings', () => {
  let container: HTMLDivElement;
  let root: Root;

  const bridge = (extra: Record<string, unknown>): void => {
    (window as unknown as { kepler: unknown }).kepler = {
      credentialStatus: async () => ({ present: false }),
      ...extra,
    };
  };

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

  const settle = async (): Promise<void> => {
    await act(async () => {
      await Promise.resolve();
    });
  };

  it('prints the check sentence the channel produced, unchanged', async () => {
    const sentence = 'kepler could not reach the update feed (connect ECONNREFUSED): offline, not up to date';
    const checkForUpdate = vi.fn(async () => ({ status: 'offline', sentence }));
    bridge({ checkForUpdate, revealUpdate: async () => ({ ok: false, sentence: 'no dmg' }) });

    await act(async () => root.render(<CredentialsPanel section="settings-updates" onClose={() => undefined} />));
    await settle();
    const row = container.querySelector('[data-settings-check-update]') as HTMLButtonElement | null;
    expect(row).not.toBeNull();
    await act(async () => row?.click());
    await settle();

    const line = container.querySelector('[data-settings-update-status]');
    expect(line?.textContent).toBe(sentence);
    expect(line?.getAttribute('data-settings-update-status')).toBe('offline');
    expect(checkForUpdate).toHaveBeenCalledTimes(1);
  });

  it('says there is no channel at all when this build exposes no check', async () => {
    bridge({});
    await act(async () => root.render(<CredentialsPanel section="settings-updates" onClose={() => undefined} />));
    await settle();
    expect(container.querySelector('[data-settings-check-update]')).toBeNull();
    expect((container.querySelector('[data-settings-update-unavailable]')?.textContent ?? '').trim()).toContain('no update channel');
  });
});
