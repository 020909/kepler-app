/**
 * The registry: a policy admitted under the address its own bytes hash to, with the
 * conformance report that admitted it.
 *
 * Two sentences this file exists to keep true. An entry is content addressed, so adding the
 * same bundle twice is a no-op and a modified bundle is a different entry rather than an edit
 * to this one. And an entry carries the mark that the check ran — the report, the method and
 * the date — because a badge that cannot say what it checked is a badge.
 */
import type { Pin } from './claim.ts';
import type { RigRecord } from './rig.ts';

/** The six lines `kepler verify` prints, in its order, and whether they add up to `ok`. */
export interface Conformance {
  readonly lines: readonly string[];
  readonly ok: boolean;
}

/** One file the entry's bundle carries, by the name the manifest gives it. */
export interface RegistryFile {
  readonly path: string;
  readonly hash: string;
  readonly size: number;
}

/** Where a stale mark begins: the date the mismatch was first seen, and what it was. */
export interface StaleMark {
  readonly since: string;
  readonly reason: string;
}

/** One admitted policy: the bundle, the claim inside it, and the machine the number was measured on. */
export interface RegistryEntry {
  readonly version: 1;
  /** The bundle's merkle root, and the folder this entry lives in. */
  readonly address: string;
  readonly claimId: string;
  /** The claim's policy pin, which is how a suite names the policy it would release. */
  readonly policy: string | null;
  /** When the claim was written, and the number it carries in one line, or null for each absence. */
  readonly writtenAt: string | null;
  readonly interval: string | null;
  /** The reference set the claim names, and the bundle file that carries it. */
  readonly referenceSetRoot: string;
  readonly referenceSetFile: string;
  /** The rig the number was measured on, or null with the sentence saying why it is absent. */
  readonly rig: RigRecord | null;
  readonly rigAbsence: string | null;
  /** When the bytes landed in the store, and when the suite last ran over them. */
  readonly admittedAt: string;
  readonly checkedAt: string;
  /** What the suite checked, in one sentence: a mark that cannot name its method is a badge. */
  readonly method: string;
  /**
   * Who signed it, in the words this build is entitled to: `identity unverified` for a key nobody
   * recorded here, `pinned by you on <date>` when a person wrote the key down.
   */
  readonly identity: string;
  /** The signing key's id, so a person can pin it. Null when the bundle is unsigned. */
  readonly keyId: string | null;
  /** When the key was pinned here, or null when nobody has. */
  readonly pinnedAt: string | null;
  readonly report: readonly string[];
  /** The bundle's files and the claim's pins, read from the store on this read rather than remembered. */
  readonly files: readonly RegistryFile[];
  readonly pins: readonly Pin[];
  readonly status: 'verified' | 'stale';
  /** Why the entry is stale and the date it was first found so, or null while it verifies. */
  readonly stale: StaleMark | null;
}

export interface RegistryListing {
  readonly entries: readonly RegistryEntry[];
  /** Entry folders that did not read as entries, by name. Never silently fewer entries. */
  readonly unreadable: readonly string[];
}

/** What a pin press answers: the key it recorded, or the sentence saying why it recorded none. */
export interface PinAnswer {
  readonly pinned: { readonly keyId: string; readonly label: string; readonly pinnedAt: string } | null;
  readonly reason: string | null;
}

/** What an admit press answers: the entry it stored, or the sentence and report it refused on. */
export interface Admission {
  readonly admitted: boolean;
  readonly entry: RegistryEntry | null;
  readonly reason: string | null;
  /** The six lines, when the check ran far enough to print them. */
  readonly report: readonly string[] | null;
  /** True when these exact bytes were already admitted and nothing was written. */
  readonly reused: boolean;
}
