import { create } from 'zustand';
import type { AccountState } from '../../../shared/account';

/**
 * Who is signed in, for every surface that draws it (sidebar, first launch, Settings › Profile).
 * Read once when the window opens (keychain only, no network unless a session needs refreshing) and
 * kept current by the main process's change event.
 */
interface AccountStore {
  readonly account: AccountState | null;
  /** The sign-in sheet, which any surface may open. */
  readonly sheetOpen: boolean;
  readonly setAccount: (account: AccountState) => void;
  readonly openSheet: () => void;
  readonly closeSheet: () => void;
  readonly refresh: () => Promise<void>;
}

let subscribed = false;

export const useAccount = create<AccountStore>((set) => ({
  account: null,
  sheetOpen: false,
  setAccount: (account) => set({ account }),
  openSheet: () => set({ sheetOpen: true }),
  closeSheet: () => set({ sheetOpen: false }),
  refresh: async () => {
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (typeof bridge?.accountStatus !== 'function') {
      set({ account: { state: 'signed-out' } });
      return;
    }
    if (!subscribed && typeof bridge.onAccountChanged === 'function') {
      subscribed = true;
      bridge.onAccountChanged((account) => set({ account }));
    }
    try {
      set({ account: await bridge.accountStatus() });
    } catch {
      set({ account: { state: 'signed-out' } });
    }
  },
}));
