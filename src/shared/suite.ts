/**
 * A task suite: the initial states a release is measured over, versioned, with the reference
 * set root they were pinned from.
 *
 * The object exists because a leaderboard compares numbers that were measured over different
 * data. A suite fixes the initial states before anybody measures anything: the tasks are the
 * episodes the reference set pins, each with the hash of its own slice, and the root binds the
 * list to one revision of one dataset. A suite that pins no root is readable and cannot be
 * released, which is why the absence is a sentence on the view rather than a null in a row.
 */
import type { RegistryEntry } from './registry.ts';

/**
 * One initial state. A task's text is null rather than empty when the dataset records none,
 * because `no task recorded` is a fact about the record and `''` is a task nobody can read.
 */
export interface SuiteTask {
  readonly episode: number;
  /** The hash of this episode's own slice, as the reference set pinned it. */
  readonly initial: string;
  readonly task: string | null;
}

export interface SuiteSeal {
  /** The simulator and version the suite is measured in. */
  readonly engine: string;
  readonly engineVersion: string;
  /** The success predicate's hash, frozen with the suite. */
  readonly predicate: string;
  /** The initial states' episode numbers, in order. */
  readonly seeds: readonly number[];
  /** The world's content hash. */
  readonly worldHash: string;
  /** The rig the reference was measured on, or null when it is not recorded. */
  readonly rig: string | null;
  readonly sealedAt: string;
}

export interface TaskSuite {
  readonly version: 1;
  readonly id: string;
  readonly suiteVersion: string;
  readonly name: string;
  /** The reference set root the initial states were pinned from, or null and not releasable. */
  readonly referenceSetRoot: string | null;
  readonly tasks: readonly SuiteTask[];
  /** The policies a release names, by the policy pin their claim carries. */
  readonly policies: readonly string[];
  readonly createdAt: string;
  /** The identity a comparison needs, or null for a suite created before sealing. */
  readonly seal?: SuiteSeal | null;
}

/** A suite as a surface reads it, with the sentence saying whether it can gate a release. */
export interface SuiteView {
  readonly suite: TaskSuite;
  readonly usable: boolean;
  readonly absence: string | null;
}

/** Why one policy in the suite cannot be released, named with the policy it is about. */
export interface ReleaseRefusal {
  readonly policy: string;
  readonly reason: 'no-claim' | 'stale-claim' | 'different-set';
  readonly sentence: string;
}

/** What the gate decided, in the lines it prints and the file a person can read back. */
export interface ReleaseGate {
  readonly version: 1;
  readonly at: string;
  readonly suite: { readonly id: string; readonly suiteVersion: string; readonly referenceSetRoot: string | null };
  readonly ok: boolean;
  readonly lines: readonly string[];
  readonly refusals: readonly ReleaseRefusal[];
}

/** One claim over the suite's set, with the interval and the machine it was measured on. */
export interface LadderRung {
  readonly address: string;
  readonly policy: string | null;
  readonly claimId: string;
  readonly writtenAt: string | null;
  readonly interval: string | null;
  /** The hostname the number was measured on, or null with the entry's sentence saying why. */
  readonly machine: string | null;
  readonly machineAbsence: string | null;
  readonly status: 'verified' | 'stale';
}

/** The suite page: the versioned suite, the claims over it, and the last verdict written. */
export interface LadderView extends SuiteView {
  readonly rungs: readonly LadderRung[];
  readonly gate: ReleaseGate | null;
  /** Why a verdict file that is on disk could not be read, or null. */
  readonly gateAbsence: string | null;
}

/** Seal a suite with the identity a comparison needs; the original object is not mutated. */
export function sealSuite(suite: TaskSuite, seal: SuiteSeal): TaskSuite {
  return { ...suite, seal };
}

/** Why a suite cannot be used for a comparison, or null when it can. */
export function sealAbsence(suite: TaskSuite): string | null {
  if (suite.seal === null || suite.seal === undefined) return 'this suite has no seal: engine, predicate, seeds and world hash were never fixed';
  if (suite.seal.seeds.length === 0) return 'this suite seals no seeds, so there is no paired sample';
  if (suite.seal.predicate === '') return 'this suite seals no predicate hash, so the question is not fixed';
  return null;
}

/** The rung one registry entry makes, or null when its claim is not over this set. */
export function rungOf(entry: RegistryEntry, referenceSetRoot: string): LadderRung | null {
  if (entry.referenceSetRoot !== referenceSetRoot) return null;
  return {
    address: entry.address,
    policy: entry.policy,
    claimId: entry.claimId,
    writtenAt: entry.writtenAt,
    interval: entry.interval,
    machine: entry.rig === null ? null : entry.rig.hostname,
    machineAbsence: entry.rigAbsence,
    status: entry.status,
  };
}

/** The ladder, newest claim first: the order a person reads a record in. */
export function ladderOf(entries: readonly RegistryEntry[], referenceSetRoot: string): readonly LadderRung[] {
  return entries
    .map((entry) => rungOf(entry, referenceSetRoot))
    .filter((rung): rung is LadderRung => rung !== null)
    .sort((left, right) => {
      if (left.writtenAt === right.writtenAt) return left.address < right.address ? -1 : 1;
      if (left.writtenAt === null) return 1;
      if (right.writtenAt === null) return -1;
      return left.writtenAt < right.writtenAt ? 1 : -1;
    });
}

/** The line a rung's interval prints, or the sentence saying the claim carries no number. */
export function intervalOf(rung: { readonly interval: string | null }): string {
  return rung.interval ?? 'no interval: this claim carries no number, so there is nothing to place on the ladder';
}

/** The machine a rung was measured on, or the entry's own sentence about the absence. */
export function machineOf(rung: { readonly machine: string | null; readonly machineAbsence: string | null }): string {
  if (rung.machine !== null) return rung.machine;
  return rung.machineAbsence ?? 'this claim does not say which machine it was measured on';
}

/** `25 Nov 2026`, from the record's own instant in UTC: one string on every runner. */
export function dayOf(instant: string | null): string {
  if (instant === null) return 'no date recorded';
  const at = new Date(instant);
  if (Number.isNaN(at.getTime())) return 'a date this build cannot read';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${at.getUTCDate()} ${months[at.getUTCMonth()]} ${at.getUTCFullYear()}`;
}