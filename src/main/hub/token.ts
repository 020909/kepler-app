/**
 * The Hugging Face token, in the login keychain and nowhere else.
 *
 * Every public dataset on the Hub is reachable without it, so its absence is the normal case rather
 * than a fault, and nothing here treats it as one. A gated or private repository is the case it
 * exists for, and the sentence a gated dataset produces ("it needs a Hub token") is only honest if
 * there is somewhere to put one.
 *
 * Three rules, the same three the Kaggle credential keeps:
 *
 * 1. **The value never comes back to a surface.** `status`, `store` and `forget` answer with whether
 *    an item is there and one sentence about it; there is no field the token could travel in. A
 *    surface that could render four characters would render them into a screenshot.
 * 2. **The token rides in one header and nowhere else.** It goes to `huggingface.co` in an
 *    `Authorization` header built by `client.ts`, and it is redacted out of anything the Hub echoes
 *    back before that is shown.
 * 3. **One item, one owner.** The service is `kepler-hub-token` — the name `shared/hub.ts` declares
 *    and `profile/index.ts` already lists among the services a profile deletion clears, so the token
 *    cannot survive a person deleting their profile — and the account is the literal `token`, because
 *    there is one Hugging Face account behind one Kepler profile. Writing clears the service first,
 *    which is the same invariant `storeInKeychain` keeps for Kaggle: a second save replaces the first
 *    rather than sitting beside it under a different account.
 *
 * Everything takes a runner so a test drives the whole path without spawning `security` and without
 * touching the token a person on this machine actually saved.
 */
import { clearSecrets, hasSecret, readSecret, writeSecret, type KeychainRun } from '../keychain/index.ts';
import { HUB_TOKEN_SERVICE } from '../../shared/hub.ts';

/** The service the token lives under, re-exported so the IPC layer and its test name one constant. */
export { HUB_TOKEN_SERVICE };

/** The account, which is a fixed name because the service holds exactly one item. */
export const HUB_TOKEN_ACCOUNT = 'token';

/** What a surface may know: whether a token is saved, and one sentence about it. Never the token. */
export interface HubTokenStatus {
  readonly present: boolean;
  readonly sentence: string;
}

const SAVED =
  'A Hugging Face token is saved in this Mac\u2019s login keychain. It is never shown again, and it is only sent to huggingface.co.';

const ABSENT =
  'No Hugging Face token is saved. Public datasets work without one; a gated dataset asks for this before it will download.';

function sentenceFor(present: boolean): string {
  return present ? SAVED : ABSENT;
}

/**
 * The token, or null when there is none. This is the reader the Hub client uses, and the only place
 * in the build that holds the value at all.
 *
 * A keychain that refuses is answered as "no token" rather than thrown: the fetch that follows then
 * fails on the repository's own 401, which names the dataset, instead of on a keychain error that
 * names nothing a person can act on.
 */
export async function readHubToken(run?: KeychainRun): Promise<string | null> {
  const options = run === undefined ? { account: HUB_TOKEN_ACCOUNT } : { account: HUB_TOKEN_ACCOUNT, run };
  const token = await readSecret(HUB_TOKEN_SERVICE, options).catch(() => null);
  return token === null || token.trim() === '' ? null : token.trim();
}

/** Whether a token is saved and what to say about it. The value is read only to know it is non-empty. */
export async function hubTokenStatus(run?: KeychainRun): Promise<HubTokenStatus> {
  const options = run === undefined ? { account: HUB_TOKEN_ACCOUNT } : { account: HUB_TOKEN_ACCOUNT, run };
  const present = await hasSecret(HUB_TOKEN_SERVICE, options).catch(() => false);
  if (!present) return { present: false, sentence: ABSENT };
  /** An item that exists and holds nothing is not a token, and a surface must not claim it is. */
  const usable = (await readHubToken(run)) !== null;
  return { present: usable, sentence: sentenceFor(usable) };
}

/**
 * Save or replace the token, and answer with the status rather than the value.
 *
 * The service is cleared first because it holds exactly one item: a token pasted after a rotation
 * must be the one used, and `-U` matches on service and account, so a write alone would replace it
 * anyway — the clear is here so a build that ever moves the account cannot leave a stale item behind.
 */
export async function storeHubToken(token: string, run?: KeychainRun): Promise<HubTokenStatus> {
  const trimmed = token.trim();
  if (trimmed === '') throw new Error('a Hugging Face token cannot be empty');
  await clearSecrets(HUB_TOKEN_SERVICE, run);
  await writeSecret(HUB_TOKEN_SERVICE, HUB_TOKEN_ACCOUNT, trimmed, run);
  return { present: true, sentence: SAVED };
}

/** Forget it. A person who pasted a token must be able to take it back, and must see it gone. */
export async function forgetHubToken(run?: KeychainRun): Promise<HubTokenStatus> {
  await clearSecrets(HUB_TOKEN_SERVICE, run).catch(() => false);
  return { present: false, sentence: ABSENT };
}
