import type { IpcMain, IpcMainEvent, IpcMainInvokeEvent } from 'electron';

/**
 * Only Kepler's own page may call into the main process (K30).
 *
 * Electron's security guidance is to validate the sender of every IPC message: a window that has
 * navigated somewhere else, or a frame embedded in it, must not be able to run a fit, read a
 * folder or write a setting. Every channel is mounted through one registrar, so the check lives
 * here once: `handle` and `on` are wrapped, and a message whose frame is not Kepler's renderer is
 * refused with a sentence rather than answered.
 */
export function isTrustedRenderer(url: string, devOrigin: string | undefined = process.env['ELECTRON_RENDERER_URL']): boolean {
  if (url === '') return false;
  if (devOrigin !== undefined && devOrigin !== '') {
    try {
      if (new URL(url).origin === new URL(devOrigin).origin) return true;
    } catch {
      return false;
    }
  }
  return url.startsWith('file://') && /\/renderer\/index\.html(?:[?#].*)?$/.test(url);
}

const REFUSED = 'refused: this request did not come from Kepler’s own window, so it was not run';

type Sender = { readonly senderFrame?: { readonly url: string } | null };

function trusted(event: Sender, check: (url: string) => boolean): boolean {
  return check(event.senderFrame?.url ?? '');
}

export function guardedIpc(ipc: IpcMain, check: (url: string) => boolean = (url) => isTrustedRenderer(url)): IpcMain {
  return new Proxy(ipc, {
    get(target, property, receiver) {
      if (property === 'handle') {
        return (channel: string, listener: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown) =>
          target.handle(channel, (event, ...args) => {
            if (!trusted(event, check)) throw new Error(REFUSED);
            return listener(event, ...args);
          });
      }
      if (property === 'on') {
        return (channel: string, listener: (event: IpcMainEvent, ...args: unknown[]) => void) =>
          target.on(channel, (event, ...args) => {
            if (!trusted(event, check)) return;
            listener(event, ...args);
          });
      }
      const value = Reflect.get(target, property, receiver) as unknown;
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
}
