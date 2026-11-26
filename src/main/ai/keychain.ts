/**
 * The provider key (the model API key), in the OS keychain and nowhere else.
 *
 * A key that lives in a settings file is a key in a backup, a sync folder and a screenshare. macOS
 * keeps it in the login keychain, where the access prompt belongs to the OS rather than to us.
 *
 * The keychain work itself is `src/main/keychain/index.ts`, which every credential in this build
 * goes through: one module for the one keychain, and the secret on stdin rather than in an argv. This
 * file is the provider's name for it, kept because the egress path and its tests know that name.
 */
import { deleteSecret, hasSecret, readSecret, writeSecret } from '../keychain/index.ts';

export const SERVICE = 'kepler-provider-key';

export class KeychainRefusal extends Error {
  readonly code: 'no-keychain' | 'not-found';
  constructor(code: KeychainRefusal['code'], message: string) {
    super(message);
    this.code = code;
    this.name = 'KeychainRefusal';
  }
}

function requireDarwin(): void {
  if (process.platform !== 'darwin') {
    throw new KeychainRefusal(
      'no-keychain',
      'Kepler stores provider keys in the operating system keychain, and this build only knows the macOS one',
    );
  }
}

export async function storeKey(account: string, secret: string): Promise<void> {
  requireDarwin();
  if (secret.trim() === '') throw new Error('Kepler will not store an empty key');
  await writeSecret(SERVICE, account, secret);
}

export async function readKey(account: string): Promise<string> {
  requireDarwin();
  const secret = await readSecret(SERVICE, { account });
  if (secret === null) throw new KeychainRefusal('not-found', `the keychain holds no key for ${account}`);
  return secret;
}

export async function deleteKey(account: string): Promise<void> {
  requireDarwin();
  /** Only the account's own item goes: another account's key is not this caller's to delete. */
  await deleteSecret(SERVICE, { account });
}

/** True when a key exists, without reading it and without returning any part of it. */
export async function hasKey(account: string): Promise<boolean> {
  requireDarwin();
  return hasSecret(SERVICE, { account });
}
