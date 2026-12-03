import { useSyncExternalStore } from 'react';

/** Whether the sidebar is shown, as Cursor's ⌘B: remembered across launches, one switch for the app. */
const KEY = 'kepler.sidebar.hidden';
const listeners = new Set<() => void>();

function read(): boolean {
  try {
    return globalThis.localStorage?.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

let hidden = read();

export function setSidebarHidden(next: boolean): void {
  hidden = next;
  try {
    globalThis.localStorage?.setItem(KEY, next ? '1' : '0');
  } catch {
    /* a locked storage keeps the choice for this window only */
  }
  for (const listener of listeners) listener();
}

export function toggleSidebar(): void {
  setSidebarHidden(!hidden);
}

export function useSidebarHidden(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => hidden,
    () => false,
  );
}
