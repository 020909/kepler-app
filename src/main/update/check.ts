/**
 * The update check: a status a person can read, and never a silent install.
 *
 * `offline` and `up-to-date` are different answers and the surface must not print the first as the
 * second: a machine with no network has not learned anything about the release, and an app that says
 * "up to date" on a failed fetch is telling a person something it does not know. The states here are
 * therefore disjoint, and each carries the sentence the surface prints.
 *
 * The beta is unsigned, so `available` is never an invitation to install in place: the download is
 * verified, revealed in Finder and installed by a person, which is `manual`. A build whose own
 * channel is `manual` keeps that status even when the feed offers a newer version, because the
 * channel is a property of this build and not of the feed.
 */
import { channelFor, verifyManifest, type UpdateManifest } from './manifest.ts';

export type UpdateStatus = 'offline' | 'up-to-date' | 'available' | 'manual' | 'failed';

export interface UpdateCheckOptions {
  /** The version this build is, as the About panel and `--version` report it. */
  readonly currentVersion: string;
  /** Where the signed manifest lives. Null when this build carries no feed at all. */
  readonly manifestUrl: string | null;
  /** The Ed25519 public key that ships with the app. */
  readonly publicKeyPem: string | null;
  /** Whether this build is signed, which is what decides its channel. */
  readonly signed: boolean;
  readonly fetchImpl?: typeof fetch;
  readonly now?: () => number;
}

export interface UpdateCheck {
  readonly status: UpdateStatus;
  readonly sentence: string;
  /** The verified manifest, present only when the feed answered and the signature matched. */
  readonly manifest: UpdateManifest | null;
  readonly checkedAt: string;
}

/** Dotted numeric versions, compared part by part, with a missing part counting as zero. */
export function compareVersions(a: string, b: string): number {
  const parts = (value: string): number[] => value.replace(/^v/, '').split('.').map((part) => {
    const digits = /^\d+/.exec(part);
    return digits === null ? 0 : Number(digits[0]);
  });
  const left = parts(a);
  const right = parts(b);
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const one = left[index] ?? 0;
    const other = right[index] ?? 0;
    if (one !== other) return one < other ? -1 : 1;
  }
  return 0;
}

/**
 * Whether the disk has room for the download before a byte is fetched.
 *
 * A 419 MB dmg over a home connection fails at the last megabyte on a full disk, and the failure
 * arrives as a hash mismatch rather than as "there is no room", which is the wrong sentence to give
 * somebody. A null reading means the platform did not answer the question; that is not a refusal,
 * it is the absence of one, and the download proceeds and can still fail honestly.
 */
export function spaceForDownload(expectedBytes: number, freeBytes: number | null): { readonly ok: boolean; readonly sentence: string } {
  if (freeBytes === null) {
    return { ok: true, sentence: `the free space could not be read, so the download proceeds and can still fail on its hash` };
  }
  /**
   * Compared in bytes and printed in megabytes: rounding both sides to the nearest megabyte made a
   * 300 kB download "0 MB" against 1,000 free bytes and called it a fit, which is the same bug the
   * preflight exists to prevent, one order of magnitude down.
   */
  const needed = Math.ceil(expectedBytes / 1_000_000);
  const free = Math.floor(freeBytes / 1_000_000);
  return freeBytes >= expectedBytes
    ? { ok: true, sentence: `${free} MB free is enough for the ${needed} MB download` }
    : { ok: false, sentence: `the download needs ${needed} MB and ${free} MB is free; free some space and try again` };
}

export async function checkForUpdate(options: UpdateCheckOptions): Promise<UpdateCheck> {
  const checkedAt = new Date(options.now?.() ?? Date.now()).toISOString();
  const done = (status: UpdateStatus, sentence: string, manifest: UpdateManifest | null = null): UpdateCheck => ({ status, sentence, manifest, checkedAt });

  if (options.manifestUrl === null) {
    return done('manual', 'this build carries no update feed: a new version is installed by hand from its dmg');
  }
  const fetchImpl = options.fetchImpl ?? fetch;
  let body: string;
  try {
    const response = await fetchImpl(options.manifestUrl);
    if (!response.ok) {
      return done('failed', `the update feed answered ${response.status}; this is not a statement about whether ${options.currentVersion} is current`);
    }
    body = await response.text();
  } catch (error) {
    return done('offline', `kepler could not reach the update feed (${error instanceof Error ? error.message : String(error)}): offline, not up to date`);
  }

  let parsed: { readonly manifest?: UpdateManifest; readonly signature?: string };
  try {
    parsed = JSON.parse(body) as { readonly manifest?: UpdateManifest; readonly signature?: string };
  } catch {
    return done('failed', 'the update feed did not answer with JSON, so nothing in it can be verified');
  }
  const manifest = parsed.manifest;
  if (manifest === undefined || typeof parsed.signature !== 'string') {
    return done('failed', 'the update feed answered without a manifest and a signature');
  }
  if (options.publicKeyPem === null) {
    return done('failed', `update ${manifest.version} could not be checked because this build ships no public key`);
  }
  const verified = verifyManifest(manifest, parsed.signature, options.publicKeyPem);
  if (!verified.ok) return done('failed', verified.sentence);

  const channel = channelFor(options.signed);
  if (compareVersions(manifest.version, options.currentVersion) <= 0) {
    return done('up-to-date', `${options.currentVersion} is the newest signed version on the ${channel} channel`, manifest);
  }
  if (channel === 'manual') {
    return done(
      'manual',
      `${manifest.version} is published and this build cannot install it in place: the dmg is verified, shown in Finder, and installed by hand`,
      manifest,
    );
  }
  return done('available', `${manifest.version} is published and signed for the ${channel} channel`, manifest);
}
