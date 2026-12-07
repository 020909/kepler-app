// @vitest-environment jsdom
/**
 * The diagnostics row in Settings: the channel, the log folder, the bundle, and About.
 *
 * The row that owed these (K15.14) is about a person reaching them, so this test presses the two
 * buttons and reads what the surface printed — not that a component exists. The channel line is
 * asserted against the words the channel view produces, so a surface that paraphrased `manual` into
 * "up to date" would fail here, which is the defect the update path exists to avoid.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CredentialsPanel } from '../src/renderer/src/components/CredentialsPanel.tsx';
import type { DiagnosticsExportView, LogsFolderView, UpdateChannelView } from '../src/shared/diagnostics.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const channel: UpdateChannelView = {
  channel: 'manual',
  signed: false,
  version: '0.9.0-beta.1',
  commit: 'd6782a9fb1234567890abcdef1234567890abcd',
  feed: false,
};

describe('the diagnostics row in Settings', () => {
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

  it('says which channel this build is on, and what that channel can do', async () => {
    const updateChannel = vi.fn(async () => channel);
    bridge({ updateChannel });
    await act(async () => root.render(<CredentialsPanel section="settings-updates" onClose={() => undefined} />));
    await settle();

    const line = container.querySelector('[data-diagnostics-channel]');
    expect(line?.getAttribute('data-diagnostics-channel')).toBe('manual');
    expect(line?.textContent).toContain('0.9.0-beta.1');
    expect(line?.textContent).toContain('installed by hand from its dmg');
    expect(line?.textContent).toContain('no feed is configured');
    expect(updateChannel).toHaveBeenCalledTimes(1);
  });

  it('opens the logs folder and prints the path the channel answered', async () => {
    const openLogsFolder = vi.fn(async (): Promise<LogsFolderView> => ({
      ok: true,
      path: '/Users/someone/Library/Application Support/Kepler/logs',
      sentence: 'opened /Users/someone/Library/Application Support/Kepler/logs in the file manager',
    }));
    bridge({ updateChannel: async () => channel, openLogsFolder });

    await act(async () => root.render(<CredentialsPanel section="settings-updates" onClose={() => undefined} />));
    await settle();
    const button = container.querySelector('[data-diagnostics-open-logs]') as HTMLButtonElement;
    expect(button).not.toBeNull();
    await act(async () => button.click());
    await settle();

    expect(openLogsFolder).toHaveBeenCalledTimes(1);
    const line = container.querySelector('[data-diagnostics-logs]');
    expect(line?.getAttribute('data-diagnostics-logs')).toBe('opened');
    expect(line?.textContent).toContain('/Library/Application Support/Kepler/logs');
  });

  it('exports the bundle and names the file and what it carried', async () => {
    const exportDiagnostics = vi.fn(async (): Promise<DiagnosticsExportView> => ({
      ok: true,
      path: '/Users/someone/Desktop/kepler-diagnostics-2026-12-02-2235.zip',
      bytes: 12_345,
      entries: ['README.txt', 'build-info.json', 'kepler.log'],
      sentence: 'wrote /Users/someone/Desktop/kepler-diagnostics-2026-12-02-2235.zip: 40 log lines, no crash report in this profile, and the build info',
    }));
    bridge({ updateChannel: async () => channel, exportDiagnostics });

    await act(async () => root.render(<CredentialsPanel section="settings-updates" onClose={() => undefined} />));
    await settle();
    const button = container.querySelector('[data-diagnostics-export]') as HTMLButtonElement;
    await act(async () => button.click());
    await settle();

    expect(exportDiagnostics).toHaveBeenCalledTimes(1);
    const line = container.querySelector('[data-diagnostics-exported]');
    expect(line?.getAttribute('data-diagnostics-exported')).toBe('written');
    expect(line?.textContent).toContain('kepler-diagnostics-2026-12-02-2235.zip');
    expect(line?.textContent).toContain('12345 bytes');
    expect(line?.textContent).toContain('3 files');
  });

  it('keeps the row when the window exposes no diagnostics channel, and says why it cannot act', async () => {
    bridge({});
    await act(async () => root.render(<CredentialsPanel section="settings-updates" onClose={() => undefined} />));
    await settle();
    expect(container.querySelector('[data-diagnostics]')).not.toBeNull();
    expect((container.querySelector('[data-diagnostics-open-logs]') as HTMLButtonElement).disabled).toBe(true);
    expect((container.querySelector('[data-diagnostics-export]') as HTMLButtonElement).disabled).toBe(true);
    expect(container.querySelector('[data-diagnostics-channel]')?.getAttribute('data-diagnostics-channel')).toBe('failed');
  });

  it('shows the running build in About, from the same channel read', async () => {
    bridge({ updateChannel: async () => channel });
    await act(async () => root.render(<CredentialsPanel section="settings-about" onClose={() => undefined} />));
    await settle();
    expect(container.querySelector('[data-about-version]')?.textContent).toBe('0.9.0-beta.1');
    expect(container.querySelector('[data-about-commit]')?.textContent).toBe(channel.commit);
    expect(container.querySelector('[data-about-channel]')?.textContent).toBe('manual');
  });
});
