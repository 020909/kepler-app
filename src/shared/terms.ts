/**
 * First-launch Terms acceptance (8 Dec 2026).
 *
 * The version is the one kyroslabs.tech/terms carries and the site stores on new accounts. Bump it
 * when the Terms change, and every install asks again on its next launch. What is stored is only the
 * version accepted and when, on this Mac: nothing is sent anywhere.
 */
export const TERMS_VERSION = '2026-12-08';
export const TERMS_URL = 'https://kyroslabs.tech/terms';
export const PRIVACY_URL = 'https://kyroslabs.tech/privacy';
export const TERMS_STORAGE_KEY = 'kepler:terms';

export interface TermsAcceptance {
  readonly version: string;
  /** ISO 8601, the moment the box was ticked and Continue pressed. */
  readonly acceptedAt: string;
}

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

export function readTermsAcceptance(storage: Storage | undefined): TermsAcceptance | null {
  try {
    const raw = storage?.getItem(TERMS_STORAGE_KEY);
    if (raw === null || raw === undefined) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const { version, acceptedAt } = parsed as Record<string, unknown>;
    if (typeof version !== 'string' || typeof acceptedAt !== 'string') return null;
    return { version, acceptedAt };
  } catch {
    return null;
  }
}

/** Accepted means accepted at the current version: an older acceptance asks again. */
export function termsAccepted(storage: Storage | undefined, version: string = TERMS_VERSION): boolean {
  return readTermsAcceptance(storage)?.version === version;
}

export function acceptTerms(storage: Storage | undefined, now: Date = new Date(), version: string = TERMS_VERSION): TermsAcceptance {
  const record: TermsAcceptance = { version, acceptedAt: now.toISOString() };
  storage?.setItem(TERMS_STORAGE_KEY, JSON.stringify(record));
  return record;
}
