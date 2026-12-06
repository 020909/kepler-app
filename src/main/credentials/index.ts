/**
 * A person's own Kaggle credential, kept where the operating system keeps secrets.
 *
 * The environment variables are a developer's path: a stranger who installs the dmg has no way to
 * set them, so the token arrived at this build through a mechanism nobody using the product could
 * reach. It now lives in the **login keychain**, through the one keychain module this build has
 * (`src/main/keychain/index.ts`), which writes the secret on stdin rather than in an argv — an
 * unsigned application asking the keychain API directly is the case that prompts for a grant it
 * cannot receive, and `security` is Apple-signed, so it does not.
 *
 * The key is never written to the profile, never put in an attempt record, never logged, and never
 * returned to a surface: a surface can learn that a credential exists and whose it is, and nothing
 * else.
 */
import { clearSecrets, describeSecret, readSecret, writeSecret, type KeychainRun } from '../keychain/index.ts';

/**
 * The service name in the keychain. One item: Kepler has one credential and it is Kaggle's.
 *
 * Overridable so a test can drive the same code without touching the credential the person using
 * this machine actually saved — a test that wrote over somebody's key would break their application
 * to prove they could have.
 */
export const KEYCHAIN_SERVICE = process.env['KEPLER_KEYCHAIN_SERVICE'] ?? 'kepler-kaggle';

export interface KaggleCredential {
  readonly username: string;
  /** Never logged, never stored in a record, redacted out of anything a service says. */
  readonly key: string;
}

/** Where a credential came from, so a person can tell their own from a leftover environment. */
export type CredentialSource = 'keychain' | 'environment' | 'file';

export interface CredentialStatus {
  readonly present: boolean;
  readonly username: string | null;
  readonly source: CredentialSource | null;
}

/**
 * The credential the process was started with, when it was started with one.
 *
 * This is the developer's path and the headless path: a session that exports `KAGGLE_USERNAME` and
 * `KAGGLE_KEY` (the API's `KGAT_` token) can train without anything having been written to a disk.
 * It is deliberately the narrowest possible function — it reads two names out of an object it is
 * given, returns them or null, and touches nothing else. The value it returns travels in an
 * `Authorization` header and nowhere else: not into an argv, not into a record, not into a log. The
 * redaction that enforces that is `redact` in `src/shared/remote.ts`, and the driver hands it
 * `secrets()`.
 *
 * A half-configured pair (a username with no key, or a key with no username) answers null rather
 * than a sentence naming which half is set: a refusal that quotes what is present tells somebody
 * holding the wrong value that they are three characters closer than they are.
 */
export function environmentCredential(environment: NodeJS.ProcessEnv = process.env): KaggleCredential | null {
  const username = (environment['KAGGLE_USERNAME'] ?? '').trim();
  const key = (environment['KAGGLE_KEY'] ?? '').trim();
  if (username === '' || key === '') return null;
  return { username, key };
}

/** The item, or null when nobody has added one. A missing item is an answer, not an error. */
export async function keychainCredential(run?: KeychainRun): Promise<KaggleCredential | null> {
  const owner = await describeSecret(KEYCHAIN_SERVICE, run);
  if (owner === null) return null;
  const key = await readSecret(KEYCHAIN_SERVICE, run === undefined ? { account: owner.account } : { account: owner.account, run });
  if (key === null) return null;
  return { username: owner.account, key };
}

/**
 * Write or replace the item. The previous one is cleared first, so a replaced key is the one used.
 *
 * The clear is the whole service, not just the account, because this service holds exactly one item
 * and the account is the Kaggle username: changing the username is a different (service, account)
 * pair, so a write that deleted only its own account would leave the old username's item behind and
 * `find-generic-password -s` would then answer with whichever it found first. A service that holds
 * several accounts, such as the provider keys, keeps them by doing the opposite.
 */
export async function storeInKeychain(credential: KaggleCredential, run?: KeychainRun): Promise<void> {
  await clearSecrets(KEYCHAIN_SERVICE, run);
  await writeSecret(KEYCHAIN_SERVICE, credential.username.trim(), credential.key.trim(), run);
}

/** Remove it, all of it. A person who forgets their credential must be able to, and must see it gone. */
export async function forgetInKeychain(run?: KeychainRun): Promise<boolean> {
  return clearSecrets(KEYCHAIN_SERVICE, run);
}

/**
 * What a surface may know: whether a credential is there, whose it is, and where it came from.
 *
 * Never the key, not even a prefix. A surface that could show four characters would be a surface
 * that puts four characters in a screenshot.
 */
export async function credentialStatus(
  environment: NodeJS.ProcessEnv = process.env,
  run?: KeychainRun,
): Promise<CredentialStatus> {
  const carried = environmentCredential(environment);
  if (carried !== null) {
    return { present: true, username: carried.username, source: 'environment' };
  }
  const owner = await describeSecret(KEYCHAIN_SERVICE, run);
  if (owner !== null) return { present: true, username: owner.account, source: 'keychain' };
  return { present: false, username: null, source: null };
}
