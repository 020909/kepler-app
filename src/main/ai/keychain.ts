/**
 * The OS keychain, and nothing else.
 *
 * A key that lives in a settings file is a key in a backup, a sync folder and a
 * screenshare. macOS keeps it in the login keychain, where the access prompt belongs
 * to the OS rather than to us.
 *
 * One honest limitation: the `security` command line takes the secret as an argument,
 * so it is visible in `ps` for the few milliseconds the call takes. A native Keychain
 * binding is the phase two fix; storing the key ourselves is not an alternative,
 * because that is the failure this module exists to avoid.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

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
  await run('security', ['add-generic-password', '-U', '-a', account, '-s', SERVICE, '-w', secret]);
}

export async function readKey(account: string): Promise<string> {
  requireDarwin();
  try {
    const { stdout } = await run('security', ['find-generic-password', '-a', account, '-s', SERVICE, '-w']);
    const secret = stdout.replace(/\n$/, '');
    if (secret === '') throw new KeychainRefusal('not-found', `the keychain holds no key for ${account}`);
    return secret;
  } catch (error) {
    if (error instanceof KeychainRefusal) throw error;
    throw new KeychainRefusal('not-found', `the keychain holds no key for ${account}`);
  }
}

export async function deleteKey(account: string): Promise<void> {
  requireDarwin();
  try {
    await run('security', ['delete-generic-password', '-a', account, '-s', SERVICE]);
  } catch {
    // A key that is not there is the state the caller wanted.
  }
}

/** True when a key exists, without reading it and without returning any part of it. */
export async function hasKey(account: string): Promise<boolean> {
  requireDarwin();
  try {
    await run('security', ['find-generic-password', '-a', account, '-s', SERVICE]);
    return true;
  } catch {
    return false;
  }
}
