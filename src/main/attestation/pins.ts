/**
 * Pinned keys: the only identity claim this build is entitled to make.
 *
 * There is no certificate authority on a machine with no network, and no Sigstore trust root either.
 * So a key is trusted for the same reason a person trusts a phone number in a paper address book:
 * somebody wrote it down here. That is a real and useful thing — it catches the stranger who
 * re-signed a bundle, and it catches the lab mate who minted a second key — and it is emphatically
 * not "verified identity", which is a claim only a CA can make.
 *
 * Everything this module prints follows from that: `identity unverified` unless the key id is in the
 * list, and `pinned by you on <date>` when it is. There is no third sentence and no upgrade for a key
 * that "looks familiar".
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** One key a person recorded. The date is theirs: the day they decided to trust it. */
export interface PinnedKey {
  readonly keyId: string;
  /** The person's own words about whose key it is. */
  readonly label: string;
  readonly pinnedAt: string;
  /** The pattern the label was pinned against, so a change can be noticed later. */
  readonly fingerprint: string;
}

/** The file the list lives in, beside the profile's other records. */
export function pinsFile(userData: string): string {
  return process.env['KEPLER_PINNED_KEYS'] ?? path.join(userData, 'pinned-keys.json');
}

/** Every pinned key, oldest first. A file that will not parse is no list rather than a crash. */
export function readPins(userData: string): readonly PinnedKey[] {
  const file = pinsFile(userData);
  if (!existsSync(file)) return [];
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is PinnedKey =>
        entry !== null &&
        typeof entry === 'object' &&
        typeof (entry as PinnedKey).keyId === 'string' &&
        typeof (entry as PinnedKey).pinnedAt === 'string',
    );
  } catch {
    return [];
  }
}

/** Records a key. Pinning the same id twice keeps the first date, because trust began then. */
export function pinKey(userData: string, pin: { keyId: string; label: string; fingerprint: string; at?: string }): PinnedKey {
  const existing = readPins(userData);
  const already = existing.find((entry) => entry.keyId === pin.keyId);
  if (already !== undefined) return already;
  const entry: PinnedKey = {
    keyId: pin.keyId,
    label: pin.label,
    fingerprint: pin.fingerprint,
    pinnedAt: pin.at ?? new Date().toISOString(),
  };
  const file = pinsFile(userData);
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, `${JSON.stringify([...existing, entry], null, 2)}\n`, { mode: 0o600 });
  return entry;
}

/** The pin for a key id, or null when nobody recorded this key on this machine. */
export function pinOf(userData: string, keyId: string): PinnedKey | null {
  return readPins(userData).find((entry) => entry.keyId === keyId) ?? null;
}

/**
 * The identity sentence, built here so no surface can invent a stronger one.
 *
 * `signed by <key id> · identity unverified · pin this key to say who it is` is the honest line for a
 * key nobody recorded, and it is the line for the overwhelming majority of bundles a stranger hands
 * over. `signed by <key id> · pinned by you on <date>` says exactly as much as this machine knows.
 */
export function sayIdentity(options: {
  readonly keyId: string;
  readonly pin: PinnedKey | null;
}): string {
  if (options.pin === null) {
    return `signed by ${options.keyId} · identity unverified · pin this key to say whose it is`;
  }
  return `signed by ${options.keyId} · pinned by you on ${options.pin.pinnedAt.slice(0, 10)}`;
}
