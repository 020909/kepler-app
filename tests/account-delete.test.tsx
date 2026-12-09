// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { AccountSection } from '../src/renderer/src/components/AccountSettings';
import { ACCOUNT_DELETION_URL } from '../src/shared/feedback-links';

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.replaceChildren(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  delete (window as { kepler?: unknown }).kepler;
  vi.restoreAllMocks();
});

describe('Delete local data / Request account deletion', () => {
  it('signs out on this Mac, then opens the Privacy request, and says the server answer comes within 30 days', async () => {
    const accountSignOut = vi.fn(async () => ({ state: 'signed-out' as const }));
    const account = {
      state: 'signed-in' as const,
      offline: false,
      user: { id: 'u1', name: 'Test Person', email: 'test@example.com', avatar: null },
    };
    (window as unknown as { kepler: unknown }).kepler = {
      accountSignOut,
      accountState: vi.fn(async () => account),
      onAccountChanged: () => () => undefined,
    };
    const opened = vi.spyOn(window, 'open').mockImplementation(() => null);

    await act(async () => root.render(<AccountSection />));
    const row = host.querySelector('[data-account-row="delete"]')!;
    expect(row.textContent).toContain('Delete local data / Request account deletion');
    expect(row.textContent).toContain('30 days');

    await act(async () => host.querySelector<HTMLButtonElement>('[data-account-delete]')!.click());

    expect(accountSignOut).toHaveBeenCalledTimes(1);
    expect(opened).toHaveBeenCalledWith(ACCOUNT_DELETION_URL, '_blank', 'noreferrer');
    expect(ACCOUNT_DELETION_URL).toBe('https://kyroslabs.tech/contact?topic=privacy');
    expect(row.textContent).toContain('Removed from this Mac');
  });
});
