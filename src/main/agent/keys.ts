/**
 * Where a provider key lives, and the four places it must never be.
 *
 * On macOS the key goes into the login keychain through the one keychain module this build has
 * (`src/main/keychain/index.ts`), which writes the secret on `security`'s stdin rather than in an
 * argv. On a machine with no keychain — Linux, and every CI runner this repository has — it goes
 * into `~/.kepler/provider-keys.json`, owner read-write only, in a directory nobody else may enter.
 *
 * That file is a fallback and it is named as one. A keychain is the only place a secret lives that
 * a backup, a sync folder and a screenshare cannot read; a Linux desktop has no keychain this build
 * can reach without a dependency it does not have, so the choice is between a 0600 file and no
 * Linux product at all. The file is refused unless its mode is exactly that, so a copy that arrives
 * through `cp` or a checkout is a refusal rather than a quiet read.
 *
 * In every case:
 *
 * - **Never argv.** Nothing here spawns a process with the key in its arguments.
 * - **Never a log line.** Nothing here prints, and the module returns the secret to exactly one
 *   caller: the request builder.
 * - **Never a record.** No key is written to the profile's database, a run record, a report or an IPC
 *   answer. `describeKey` answers whether one exists and where it came from, and nothing else.
 * - **Never committed.** The fallback path is under the person's home, outside any repository.
 */
import { chmodSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import type { KeyStatus, ProviderKind } from '../../shared/agent.ts';
import { PROVIDER_KEY_ENV, keyAccount, keyFromEnvironment } from '../../shared/agent.ts';
import { deleteKey, hasKey, readKey, storeKey } from '../ai/keychain.ts';

/** The environment override a test (or a headless run) uses to keep a stray key off the real store. */
export const KEYS_FILE_ENV = 'KEPLER_KEYS_FILE';

/** The names a developer's shell may carry. Read-only, never imported into the store. */
const ENVIRONMENT_NAMES: Record<ProviderKind, readonly string[]> = PROVIDER_KEY_ENV;

export class KeyStoreRefusal extends Error {
  readonly code: 'unreadable' | 'permissions' | 'corrupt';
  constructor(code: KeyStoreRefusal['code'], message: string) {
    super(message);
    this.code = code;
    this.name = 'KeyStoreRefusal';
  }
}

/** The file the fallback store uses, and the sentence the pane prints about where a key goes. */
export function keysFile(): string {
  const given = process.env[KEYS_FILE_ENV];
  if (given !== undefined && given.trim() !== '') return given;
  return path.join(homedir(), '.kepler', 'provider-keys.json');
}

/** True when this machine has the keychain this build knows how to use. */
export function hasKeychain(): boolean {
  return process.platform === 'darwin' && (process.env[KEYS_FILE_ENV] ?? '') === '';
}

/** Where a key will be written: the keychain, or the named file, in a form a sentence can use. */
export function keyStorage(): { readonly kind: 'keychain' | 'file'; readonly location: string } {
  return hasKeychain()
    ? { kind: 'keychain', location: 'this Mac’s login keychain' }
    : { kind: 'file', location: keysFile() };
}

/**
 * Where a key lives, as a sentence the pane can print before anything has been saved: a person who is
 * being asked for a secret should be told where it goes, not where one went.
 */
export function storageSentence(): string {
  const storage = keyStorage();
  return storage.kind === 'keychain'
    ? `Keys live in ${storage.location}: never in a file this application writes, never in an argv, a record or a log.`
    : `Keys live in ${storage.location}, owner read-write only (mode 0600), because this platform has no keychain this build can reach.`;
}

interface KeyFile {
  readonly version: number;
  readonly keys: Record<string, string>;
}

function readFileStore(): KeyFile {
  const file = keysFile();
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return { version: 1, keys: {} };
  }
  /**
   * A store another account can read is not a store: the whole point of the fallback is that the
   * secret is the owner's. A mode widened by a copy is refused, naming the mode and the one command
   * that fixes it, rather than read.
   */
  const info = statSync(file);
  if ((info.mode & 0o077) !== 0) {
    throw new KeyStoreRefusal(
      'permissions',
      `${file} is readable by more than you (mode ${(info.mode & 0o777).toString(8)}), so it was not read; run chmod 600 ${file} and try again`,
    );
  }
  try {
    const parsed = JSON.parse(text) as Partial<KeyFile>;
    const keys = typeof parsed.keys === 'object' && parsed.keys !== null ? parsed.keys : {};
    const clean: Record<string, string> = {};
    for (const [account, secret] of Object.entries(keys)) {
      if (typeof secret === 'string' && secret !== '') clean[account] = secret;
    }
    return { version: 1, keys: clean };
  } catch {
    throw new KeyStoreRefusal('corrupt', `${file} is not the JSON this build writes, so no key was read from it`);
  }
}

function writeFileStore(next: KeyFile): void {
  const file = keysFile();
  const folder = path.dirname(file);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  try {
    chmodSync(folder, 0o700);
  } catch {
    /** A directory already owned with a wider mode is widened by its parent, not by us. */
  }
  writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
  /** `writeFileSync`'s mode is filtered by the umask on a create; a file that already existed keeps its own. */
  chmodSync(file, 0o600);
}

function environmentKey(kind: ProviderKind): string | null {
  for (const name of ENVIRONMENT_NAMES[kind]) {
    const value = process.env[name];
    if (value !== undefined && value.trim() !== '') return value.trim();
  }
  return null;
}

/**
 * The secret for a provider, or null when nobody has given one. Local providers have none and this
 * answers null for them without touching a store; a provider whose key is environment-only never
 * reaches a store at all, so a key the machine carries is never copied into a second place.
 */
export async function readProviderKey(kind: ProviderKind): Promise<string | null> {
  if (kind === 'local') return environmentKey('local');
  if (keyFromEnvironment(kind)) return environmentKey(kind);
  if (hasKeychain()) {
    try {
      return await readKey(keyAccount(kind));
    } catch {
      return environmentKey(kind);
    }
  }
  const stored = readFileStore().keys[keyAccount(kind)] ?? null;
  return stored ?? environmentKey(kind);
}

/** Whether a key exists and where it came from, without reading the secret where that is possible. */
export async function describeProviderKey(kind: ProviderKind): Promise<KeyStatus> {
  if (kind === 'local') return { present: true, source: null };
  if (keyFromEnvironment(kind)) {
    return environmentKey(kind) === null ? { present: false, source: null } : { present: true, source: 'environment' };
  }
  if (hasKeychain()) {
    if (await hasKey(keyAccount(kind)).catch(() => false)) return { present: true, source: 'keychain' };
    return environmentKey(kind) === null ? { present: false, source: null } : { present: true, source: 'environment' };
  }
  const stored = readFileStore().keys[keyAccount(kind)];
  if (stored !== undefined) return { present: true, source: 'file' };
  return environmentKey(kind) === null ? { present: false, source: null } : { present: true, source: 'environment' };
}

/** Write or replace the key for a provider. An empty key is refused rather than stored as nothing. */
export async function saveProviderKey(kind: ProviderKind, secret: string): Promise<void> {
  const trimmed = secret.trim();
  if (trimmed === '') throw new KeyStoreRefusal('unreadable', 'Kepler will not store an empty key');
  if (kind === 'local') {
    throw new KeyStoreRefusal('unreadable', 'a model on this machine needs no key, so there is nothing to store');
  }
  if (keyFromEnvironment(kind)) {
    throw new KeyStoreRefusal(
      'unreadable',
      `${kind}'s key is read from ${PROVIDER_KEY_ENV[kind].join(' or ')} in this process's environment, and this build has no field for it: a second copy here would be a secret in two places for no gain`,
    );
  }
  if (hasKeychain()) {
    await storeKey(keyAccount(kind), trimmed);
    return;
  }
  const store = readFileStore();
  writeFileStore({ version: 1, keys: { ...store.keys, [keyAccount(kind)]: trimmed } });
}

/** Remove a provider's key, and only that provider's. */
export async function forgetProviderKey(kind: ProviderKind): Promise<boolean> {
  if (kind === 'local' || keyFromEnvironment(kind)) return false;
  if (hasKeychain()) {
    await deleteKey(keyAccount(kind)).catch(() => undefined);
    return true;
  }
  const store = readFileStore();
  if (store.keys[keyAccount(kind)] === undefined) return false;
  const next: Record<string, string> = {};
  for (const [account, secret] of Object.entries(store.keys)) {
    if (account !== keyAccount(kind)) next[account] = secret;
  }
  writeFileStore({ version: 1, keys: next });
  return true;
}
