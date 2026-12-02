// @vitest-environment jsdom
/**
 * The update block in the sheet: the sentence the check produced, unchanged, and an honest line when
 * there is nothing to reveal.
 *
 * The property that matters is that `offline` never reads as `up to date` on screen, so the assertions
 * compare against the check's own sentence rather than a retyped one.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UpdatePanel } from '../src/renderer/src/components/UpdatePanel.tsx';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('the update block', () => {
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

  const settle = async (): Promise<void> => {
    await act(async () => { await Promise.resolve(); });
  };

  it('prints the check sentence verbatim, so offline cannot read as up to date', async () => {
    const sentence = 'kepler could not reach the update feed (getaddrinfo ENOTFOUND): offline, not up to date';
    const checkForUpdate = vi.fn(async () => ({ status: 'offline', sentence }));
    await act(async () => root.render(<UpdatePanel probe={{ checkForUpdate }} />));
    const button = container.querySelector('[data-settings-check-update]') as HTMLButtonElement;
    expect(button.textContent).toBe('Check for updates');
    await act(async () => button.click());
    await settle();

    const line = container.querySelector('[data-settings-update-status]');
    expect(line?.textContent).toBe(sentence);
    expect(line?.getAttribute('data-settings-update-status')).toBe('offline');
    // The only place the phrase appears is inside the check's own sentence, which negates it. A
    // component that added "you are up to date" beside an offline answer would show twice.
    const said = container.textContent ?? '';
    expect(said.split('up to date').length - 1).toBe(sentence.split('up to date').length - 1);
  });

  it('says there is nothing to reveal when the check offers a version and nothing is downloaded', async () => {
    const checkForUpdate = vi.fn(async () => ({ status: 'available', sentence: '0.9.1 is published and signed for the stable channel' }));
    await act(async () => root.render(<UpdatePanel probe={{ checkForUpdate }} />));
    await act(async () => (container.querySelector('[data-settings-check-update]') as HTMLButtonElement).click());
    await settle();
    expect(container.querySelector('[data-settings-reveal-update]')).toBeNull();
    expect(container.querySelector('[data-settings-update-nodownload]')?.textContent).toContain('Nothing is downloaded on this machine yet');
  });

  it('reveals a downloaded dmg and prints what Finder said', async () => {
    const checkForUpdate = vi.fn(async () => ({ status: 'available', sentence: '0.9.1 is published and signed for the stable channel' }));
    const revealUpdate = vi.fn(async (update: { version: string; path: string }) => ({ ok: true, sentence: `Kepler ${update.version} is verified and shown in Finder` }));
    const downloaded = { version: '0.9.1', path: '/tmp/Kepler.dmg' };
    await act(async () => root.render(<UpdatePanel probe={{ checkForUpdate, revealUpdate, downloaded }} />));
    await act(async () => (container.querySelector('[data-settings-check-update]') as HTMLButtonElement).click());
    await settle();

    const reveal = container.querySelector('[data-settings-reveal-update]') as HTMLButtonElement;
    expect(reveal.textContent).toBe('Show the dmg in Finder');
    await act(async () => reveal.click());
    await settle();
    expect(revealUpdate).toHaveBeenCalledWith({ version: '0.9.1', path: '/tmp/Kepler.dmg' });
    expect(container.querySelector('[data-settings-update-reveal]')?.textContent).toContain('shown in Finder');
  });

  it('reads a check that threw as a failure, never as a statement about being current', async () => {
    const checkForUpdate = vi.fn(async () => {
      throw new Error('the feed answered 500');
    });
    await act(async () => root.render(<UpdatePanel probe={{ checkForUpdate }} />));
    await act(async () => (container.querySelector('[data-settings-check-update]') as HTMLButtonElement).click());
    await settle();
    const line = container.querySelector('[data-settings-update-status]');
    expect(line?.getAttribute('data-settings-update-status')).toBe('failed');
    expect(line?.textContent).toContain('the feed answered 500');
    expect(line?.textContent).toContain('not a statement about whether this version is current');
  });

  it('says the build has no update channel rather than showing a button that cannot work', async () => {
    await act(async () => root.render(<UpdatePanel probe={undefined} />));
    expect(container.querySelector('[data-settings-check-update]')).toBeNull();
    expect(container.querySelector('[data-settings-update-unavailable]')?.textContent).toContain('no update channel');
  });
});
