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

/** The item, or null when nobody has added one. A missing item is an answer, not an error. */
export async function keychainCredential(run?: KeychainRun): Promise<KaggleCredential | null> {
  const owner = await describeSecret(KEYCHAIN_SERVICE, run);
  if (owner === null) return null;
  const key = await readSecret(KEYCHAIN_SERVICE, run === undefined ? { account: owner.account } : { account: owner.account, run });
  if (key === null) return null;
  return { username: owner.account, key };
}

/** Write or replace the item. The previous one is cleared first, so a replaced key is the one used. */
export async function storeInKeychain(credential: KaggleCredential, run?: KeychainRun): Promise<void> {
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
  if ((environment['KAGGLE_USERNAME'] ?? '') !== '' && (environment['KAGGLE_KEY'] ?? '') !== '') {
    return { present: true, username: String(environment['KAGGLE_USERNAME']), source: 'environment' };
  }
  const owner = await describeSecret(KEYCHAIN_SERVICE, run);
  if (owner !== null) return { present: true, username: owner.account, source: 'keychain' };
  return { present: false, username: null, source: null };
}
