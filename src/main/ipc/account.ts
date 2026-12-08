/**
 * The Kyros Labs account's channels (7 Dec 2026). Every answer is a value the sheet can draw; the
 * refresh token never crosses this bridge, in either direction.
 */
import { BrowserWindow, shell, type IpcMain } from 'electron';
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import type { OAuthProvider } from '../../shared/account.ts';
import { ACCOUNT_SERVICE, AccountService, type SecretStore } from '../account/index.ts';
import { clearSecrets, readSecret, writeSecret } from '../keychain/index.ts';
import { isSafeExternalUrl } from '../external-links.ts';

export const ACCOUNT_STATUS = 'kepler:account:status';
export const ACCOUNT_METHODS = 'kepler:account:methods';
export const ACCOUNT_EMAIL = 'kepler:account:email';
export const ACCOUNT_VERIFY = 'kepler:account:verify';
export const ACCOUNT_OAUTH = 'kepler:account:oauth';
export const ACCOUNT_BROWSER = 'kepler:account:browser';
export const ACCOUNT_LOCAL = 'kepler:account:local';
export const ACCOUNT_SIGN_OUT = 'kepler:account:sign-out';
/** Sent to every window when who is signed in changes. */
export const ACCOUNT_CHANGED = 'kepler:account:changed';

/** The login keychain on macOS; elsewhere a file only its owner may read, as provider keys do. */
function secretStore(): SecretStore {
  if (process.platform === 'darwin' && (process.env['KEPLER_KEYS_FILE'] ?? '') === '') {
    return {
      read: () => readSecret(ACCOUNT_SERVICE, { account: 'refresh-token' }),
      write: (secret) => writeSecret(ACCOUNT_SERVICE, 'refresh-token', secret),
      clear: async () => {
        await clearSecrets(ACCOUNT_SERVICE);
      },
    };
  }
  const file = path.join(homedir(), '.kepler', 'account-token');
  return {
    read: async () => {
      try {
        return readFileSync(file, 'utf8').trim() || null;
      } catch {
        return null;
      }
    },
    write: async (secret) => {
      mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      writeFileSync(file, secret, { mode: 0o600 });
      chmodSync(file, 0o600);
    },
    clear: async () => {
      rmSync(file, { force: true });
    },
  };
}

export function registerAccountIpc(ipcMain: IpcMain, profile: string): AccountService {
  const account = new AccountService({
    profile,
    secrets: secretStore(),
    openExternal: async (url) => {
      if (isSafeExternalUrl(url)) await shell.openExternal(url);
    },
    // A local build of the site can be tried with KEPLER_SIGNIN_URL=http://localhost:3000/signin.
    ...(process.env['KEPLER_SIGNIN_URL'] ? { signinUrl: process.env['KEPLER_SIGNIN_URL'] } : {}),
    focus: () => {
      const window = BrowserWindow.getAllWindows().find((candidate) => !candidate.isDestroyed());
      if (window === undefined) return;
      if (window.isMinimized()) window.restore();
      window.show();
      window.focus();
    },
    onChange: (state) => {
      for (const window of BrowserWindow.getAllWindows()) {
        if (!window.isDestroyed()) window.webContents.send(ACCOUNT_CHANGED, state);
      }
    },
  });
  ipcMain.handle(ACCOUNT_STATUS, async () => account.status());
  ipcMain.handle(ACCOUNT_METHODS, async () => account.methods());
  ipcMain.handle(ACCOUNT_EMAIL, async (_event, request: { readonly email?: unknown }) =>
    account.sendEmail(typeof request?.email === 'string' ? request.email : ''),
  );
  ipcMain.handle(ACCOUNT_VERIFY, async (_event, request: { readonly email?: unknown; readonly code?: unknown }) =>
    account.verifyCode(typeof request?.email === 'string' ? request.email : '', typeof request?.code === 'string' ? request.code : ''),
  );
  ipcMain.handle(ACCOUNT_OAUTH, async (_event, provider: unknown) => {
    if (provider !== 'github' && provider !== 'google') return { ok: false, line: 'That sign-in provider is not offered.' };
    return account.oauth(provider as OAuthProvider);
  });
  ipcMain.handle(ACCOUNT_BROWSER, async () => account.browser());
  ipcMain.handle(ACCOUNT_LOCAL, async () => account.continueLocally());
  ipcMain.handle(ACCOUNT_SIGN_OUT, async () => account.signOut());
  return account;
}
