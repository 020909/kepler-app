// @vitest-environment jsdom
/**
 * The Hugging Face row in Settings: the field a gated dataset's refusal sends a person to.
 *
 * A gated dataset says "it needs a Hub token", so there has to be a place to put one and the row has
 * to say what will become of it. This test presses the row rather than checking that a component
 * exists: it types a token, submits, and reads what the surface printed. It also holds the one rule
 * the row cannot break — nothing it renders contains the token, and the field clears once it is
 * saved, because a password input that keeps its value keeps it in the DOM.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CredentialsPanel } from '../src/renderer/src/components/CredentialsPanel.tsx';
import type { HubTokenStatus } from '../src/main/hub/token.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TOKEN = 'hf_notarealtoken0123456789abcdef';
const SAVED: HubTokenStatus = {
  present: true,
  sentence: 'A Hugging Face token is saved in this Mac\u2019s login keychain. It is never shown again, and it is only sent to huggingface.co.',
};
const ABSENT: HubTokenStatus = {
  present: false,
  sentence: 'No Hugging Face token is saved. Public datasets work without one; a gated dataset asks for this before it will download.',
};

describe('the Hugging Face token row in Settings', () => {
  let container: HTMLDivElement;
  let root: Root;

  const bridge = (extra: Record<string, unknown>): void => {
    (window as unknown as { kepler: unknown }).kepler = {
      credentialStatus: async () => ({ present: false, username: null, source: null }),
      hubTokenStatus: async () => ABSENT,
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

  const section = (): HTMLElement => {
    const found = container.querySelector<HTMLElement>('#settings-huggingface');
    expect(found).not.toBeNull();
    return found as HTMLElement;
  };

  const field = (): HTMLInputElement => section().querySelector('input[aria-label="Hugging Face token"]') as HTMLInputElement;

  const type = async (value: string): Promise<void> => {
    const element = field();
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(element, value);
      element.dispatchEvent(new Event('input', { bubbles: true }));
      element.dispatchEvent(new Event('change', { bubbles: true }));
      await Promise.resolve();
    });
  };

  const submit = async (): Promise<void> => {
    const form = section().querySelector('form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await settle();
  };

  it('is not there until a token is saved, and says where a token would go', async () => {
    bridge({});
    await act(async () => root.render(<CredentialsPanel section="settings-huggingface" onClose={() => undefined} />));
    await settle();

    const status = section().querySelector('[data-hub-token-state]');
    expect(status?.getAttribute('data-hub-token-state')).toBe('absent');
    expect(status?.textContent).toBe('Not saved');
    /** The sentence a person must read before typing a secret into the field. */
    expect(section().textContent).toContain('Stored in this Mac\u2019s login keychain and never shown again.');
    /** One short line on screen, the whole sentence on hover. */
    const line = [...section().querySelectorAll('p')].find((entry) => entry.getAttribute('title') !== null);
    expect(line?.getAttribute('title')).toBe(ABSENT.sentence);
  });

  it('saves the token, clears the field, and never renders the value', async () => {
    const hubTokenSave = vi.fn(async () => SAVED);
    bridge({ hubTokenSave });
    await act(async () => root.render(<CredentialsPanel section="settings-huggingface" onClose={() => undefined} />));
    await settle();

    const save = section().querySelector('button[type="submit"]') as HTMLButtonElement;
    expect(save.disabled).toBe(true);

    await type(TOKEN);
    expect(save.disabled).toBe(false);
    await submit();

    expect(hubTokenSave).toHaveBeenCalledTimes(1);
    expect(hubTokenSave).toHaveBeenCalledWith({ token: TOKEN });
    /** The field is empty again, so the value is not sitting in the DOM. */
    expect(field().value).toBe('');
    expect(section().querySelector('[data-hub-token-state]')?.getAttribute('data-hub-token-state')).toBe('saved');
    expect(container.textContent).not.toContain(TOKEN);
  });

  it('offers Remove once a token is saved, and goes back to Not saved', async () => {
    const hubTokenForget = vi.fn(async () => ABSENT);
    bridge({ hubTokenStatus: async () => SAVED, hubTokenForget });
    await act(async () => root.render(<CredentialsPanel section="settings-huggingface" onClose={() => undefined} />));
    await settle();

    const remove = [...section().querySelectorAll('button')].find((button) => button.textContent === 'Remove') as
      | HTMLButtonElement
      | undefined;
    expect(remove).toBeDefined();
    await act(async () => remove?.click());
    await settle();

    expect(hubTokenForget).toHaveBeenCalledTimes(1);
    expect(section().querySelector('[data-hub-token-state]')?.getAttribute('data-hub-token-state')).toBe('absent');
  });

  it('keeps the row when the window exposes no token channel, rather than hiding the field', async () => {
    bridge({ hubTokenStatus: undefined });
    await act(async () => root.render(<CredentialsPanel section="settings-huggingface" onClose={() => undefined} />));
    await settle();

    expect(section()).not.toBeNull();
    expect(field()).not.toBeNull();
    expect(section().querySelector('[data-hub-token-state]')?.getAttribute('data-hub-token-state')).toBe('checking');
  });
});
