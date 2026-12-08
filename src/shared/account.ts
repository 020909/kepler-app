/**
 * A Kyros Labs account for Kepler: optional, and never needed to use the app.
 *
 * The account server is a Supabase project. Its URL and publishable key are public by design (they
 * identify the project; every permission is enforced on the server), so they live here rather than in
 * a secret store. The person's session is the secret: its refresh token lives in the login keychain
 * and nowhere else, and the renderer only ever sees who is signed in.
 */

export const ACCOUNT_SERVER = {
  url: 'https://nfzqkhhvxaatktumgnth.supabase.co',
  publishableKey: 'sb_publishable_fv9MfmMpxVqFbQPtGd_kpw_o_dVk1AZ',
} as const;

/** The one host an account call may reach, named so Privacy can say it. */
export const ACCOUNT_HOST = new URL(ACCOUNT_SERVER.url).host;

/** The loopback port a sign-in link or an OAuth provider sends the browser back to. */
export const ACCOUNT_CALLBACK_PORT = 54917;
export const ACCOUNT_CALLBACK_PATH = '/auth/callback';
export const ACCOUNT_CALLBACK_URL = `http://127.0.0.1:${String(ACCOUNT_CALLBACK_PORT)}${ACCOUNT_CALLBACK_PATH}`;

/**
 * Where "Sign in" sends the browser: the Kyros Labs site signs the person in (email code, GitHub or
 * Google) and hands the session back to the loopback page at ACCOUNT_HANDOFF_PATH.
 */
export const ACCOUNT_SIGNIN_URL = 'https://kyroslabs.tech/signin';
export const ACCOUNT_HANDOFF_PATH = '/auth/handoff';

export type OAuthProvider = 'github' | 'google';

export interface AccountUser {
  readonly id: string;
  readonly email: string | null;
  readonly name: string | null;
  /** A data URL, fetched by the main process, because the window may not load remote images. */
  readonly avatar: string | null;
  readonly provider: string | null;
}

export type AccountState =
  /** Signed in: the session refreshed, or was refreshed recently enough. */
  | { readonly state: 'signed-in'; readonly user: AccountUser; readonly offline: boolean }
  /** Nobody is signed in on this Mac. */
  | { readonly state: 'signed-out' }
  /** The person chose to use Kepler without an account. */
  | { readonly state: 'local' };

/** Which ways in the account server has switched on, read from its public settings. */
export interface AccountMethods {
  readonly email: boolean;
  readonly github: boolean;
  readonly google: boolean;
  /** False when the server could not be reached; the sheet then offers only Continue locally. */
  readonly reachable: boolean;
}

export interface AccountAnswer {
  readonly ok: boolean;
  /** One short sentence for the screen. */
  readonly line: string;
  readonly account?: AccountState;
}

export function initialsOf(user: Pick<AccountUser, 'name' | 'email'>): string {
  const source = (user.name ?? user.email ?? '?').trim();
  const words = source.split(/[\s@._-]+/).filter(Boolean);
  const letters = words.length >= 2 ? `${words[0]![0]}${words[1]![0]}` : source.slice(0, 2);
  return letters.toUpperCase();
}

export function isEmail(text: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(text.trim());
}
