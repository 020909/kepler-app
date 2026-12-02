// @vitest-environment jsdom
/**
 * The feedback block: the preview is the mail, and nothing is sent by this component.
 *
 * The preview equals the file is K19.18's promise, so the assertion compares the rendered text to the
 * string the prepare step returned rather than to a literal written here.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FeedbackPanel } from '../src/renderer/src/components/FeedbackPanel.tsx';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PREVIEW = ['kepler 0.9.0-beta.1 (105107aaa)', 'platform darwin x64', 'last run none', 'last crash none', '--- last 200 log lines, secrets redacted ---', 'boot', 'quit'].join('\n');

describe('the feedback block', () => {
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

  it('shows exactly the text it will send, then hands a mail URL to the machine', async () => {
    const prepare = vi.fn(async () => ({ preview: PREVIEW, mailto: 'mailto:feedback%40example.invalid?subject=x', sentence: 'the report is in your mail client as a draft; nothing is sent until you press send there' }));
    const open = vi.fn();
    await act(async () => root.render(<FeedbackPanel probe={{ prepare, open }} />));
    await act(async () => (container.querySelector('[data-settings-preview-feedback]') as HTMLButtonElement).click());
    await settle();

    expect(container.querySelector('[data-settings-feedback-preview]')?.textContent).toBe(PREVIEW);
    expect(container.querySelector('[data-settings-feedback-sentence]')?.textContent).toContain('nothing is sent until you press send');
    // Nothing has been opened yet: the preview is a separate act from the send.
    expect(open).not.toHaveBeenCalled();

    await act(async () => (container.querySelector('[data-settings-send-feedback]') as HTMLButtonElement).click());
    expect(open).toHaveBeenCalledWith('mailto:feedback%40example.invalid?subject=x');
  });

  it('offers no send button when there is nowhere to send it', async () => {
    const prepare = vi.fn(async () => ({ preview: PREVIEW, mailto: null, sentence: 'this build has no feedback address configured' }));
    const open = vi.fn();
    await act(async () => root.render(<FeedbackPanel probe={{ prepare, open }} />));
    await act(async () => (container.querySelector('[data-settings-preview-feedback]') as HTMLButtonElement).click());
    await settle();
    const send = container.querySelector('[data-settings-send-feedback]') as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    await act(async () => send.click());
    expect(open).not.toHaveBeenCalled();
  });

  it('reads a refused report as an error rather than an empty preview', async () => {
    const prepare = vi.fn(async () => {
      throw new Error('the profile is unreadable');
    });
    await act(async () => root.render(<FeedbackPanel probe={{ prepare, open: vi.fn() }} />));
    await act(async () => (container.querySelector('[data-settings-preview-feedback]') as HTMLButtonElement).click());
    await settle();
    expect(container.querySelector('[data-settings-feedback-error]')?.textContent).toContain('the profile is unreadable');
    expect(container.querySelector('[data-settings-feedback-preview]')).toBeNull();
  });
});
