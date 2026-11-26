/**
 * The intake ladder: a foreign corpus read into the same take table the gates read.
 *
 * The product's own datasets are LeRobot v3, and the gates over them (the audit's six checks, the
 * reference sets, the loop) are written against that table. A lab that has been recording since
 * before Kepler has ROS bags, RLDS shards, zarr replays and legacy ALOHA files instead, and the
 * field's answer to that is one `port_<corpus>.py` per team, written by whoever ported it, with the
 * guesses undocumented. This ladder is the same job with the guesses named: the format is decided
 * from what is on disk rather than from what a person says it is, every field it mapped says where
 * it came from, and every channel it could not reconstruct is a **hole with a name** rather than a
 * default that will make every downstream number wrong in one direction.
 *
 * Three rules are types here rather than comments:
 *
 * 1. **A hole is a sentence, not a zero.** `IntakeHole` carries prose, and the surface renders the
 *    whole list with no disclosure in front of it. A conversion that filled a missing action column
 *    with zeros would be indistinguishable, later, from a recording whose robot really did not move.
 * 2. **A refusal names the format and the missing piece.** A rung that cannot read a container
 *    correctly refuses by name — the MCAP case is the one this build takes — because a reader that
 *    half reads an index produces a corpus that looks converted and is not.
 * 3. **The card is one object.** The report a person reads and the report a test asserts are the
 *    same value, so nothing the surface shows can exist outside what the conversion actually did.
 */
import type { AuditFlag, AuditKind } from './audit.ts';

export const INTAKE_VERSION = 1;

export type IntakeFormat = 'lerobot' | 'rosbag2' | 'mcap' | 'rosbag1' | 'droid' | 'umi' | 'aloha' | 'unknown';

/** What the ladder decided a folder is, and the evidence it decided on. */
export interface IntakeDetection {
  readonly root: string;
  readonly format: IntakeFormat;
  /** The files that decided it, named so a person can check the decision rather than trust it. */
  readonly evidence: string;
  /** Markers for other formats that were also on disk; the ladder takes the first rung it matched. */
  readonly also: readonly string[];
  /** True for LeRobot v3: the native table is reported and never converted. */
  readonly native: boolean;
  /** For a rung this build refuses wholesale: the sentence naming the format and the missing piece. */
  readonly refusal: string | null;
}

/** One field the converted table carries, and the place in the foreign format it came from. */
export interface IntakeField {
  readonly field: string;
  readonly source: string;
}

/** One thing the conversion could not reconstruct. Never filled; always named. */
export interface IntakeHole {
  readonly name: string;
  readonly sentence: string;
}

/** One part of the folder that was read around rather than read, and why. */
export interface IntakeIgnored {
  readonly name: string;
  readonly reason: string;
}

export interface IntakeEpisode {
  readonly episode: number;
  /** The name the foreign folder gave it, so a person can find the original. */
  readonly source: string;
  readonly frames: number;
  readonly task: string | null;
}

/** The audit's own summary, over the converted table rather than over the folder it came from. */
export interface IntakeChecks {
  readonly episodes: number;
  readonly frames: number;
  /** False when the audit's budget stopped it short, which the card says rather than rounding up. */
  readonly complete: boolean;
  readonly total: number;
  readonly byKind: Readonly<Record<AuditKind, number>>;
  /** The flags themselves, capped: a card lists the first few and counts the rest. */
  readonly first: readonly AuditFlag[];
}

/** Everything one conversion did, as the card reads it. */
export interface IntakeReport {
  readonly version: number;
  readonly root: string;
  readonly format: IntakeFormat;
  readonly detection: IntakeDetection;
  readonly converted: boolean;
  /** The take table the conversion wrote, or null when nothing was written. */
  readonly destination: string | null;
  readonly filesRead: readonly string[];
  readonly episodes: readonly IntakeEpisode[];
  readonly frames: number;
  readonly fields: readonly IntakeField[];
  readonly holes: readonly IntakeHole[];
  readonly ignored: readonly IntakeIgnored[];
  readonly refusal: string | null;
  readonly checks: IntakeChecks | null;
}

export interface IntakeRequest {
  readonly root: string;
}

/**
 * A step of the read, in the same shape every other ingest reports: adoption's source rows and the
 * environment's build steps both read as `label · detail` with a state, so a person who has watched
 * one of those watches this one without learning anything new.
 */
export interface IntakeProgress {
  readonly step: 'detect' | 'read' | 'write' | 'audit';
  readonly label: string;
  readonly detail: string | null;
  readonly state: 'pending' | 'reading' | 'done' | 'skipped';
}

export const INTAKE_STEPS: readonly IntakeProgress[] = [
  { step: 'detect', label: 'deciding what this folder is', detail: null, state: 'pending' },
  { step: 'read', label: 'reading the foreign format', detail: null, state: 'pending' },
  { step: 'write', label: 'writing the take table', detail: null, state: 'pending' },
  { step: 'audit', label: 'running the six checks over it', detail: null, state: 'pending' },
];

/** What a person reads while a step runs, and what the finished line reads after it. */
export function progressLine(progress: readonly IntakeProgress[]): string {
  const reading = progress.find((entry) => entry.state === 'reading');
  if (reading !== undefined) return reading.detail === null ? reading.label : `${reading.label} \u00b7 ${reading.detail}`;
  const done = progress.filter((entry) => entry.state === 'done' || entry.state === 'skipped').length;
  return `${done} of ${progress.length} steps`;
}

const FORMAT_NAMES: Readonly<Record<IntakeFormat, string>> = {
  lerobot: 'LeRobot v3',
  rosbag2: 'rosbag2 (sqlite3)',
  mcap: 'rosbag2 (MCAP)',
  rosbag1: 'ROS 1 bag',
  droid: 'DROID (RLDS parquet)',
  umi: 'UMI (zarr)',
  aloha: 'legacy ALOHA (HDF5)',
  unknown: 'no known format',
};

export function formatName(format: IntakeFormat): string {
  return FORMAT_NAMES[format];
}

/**
 * The one line a card leads with: what it is, how many takes came out of it, and what was lost.
 *
 * The holes are counted in the same sentence as the takes on purpose. A line that says
 * `1 episode · 300 frames` and leaves the missing action column to a list further down reads as a
 * clean import, and the list further down is the part nobody reads.
 */
export function cardLine(report: IntakeReport): string {
  if (report.refusal !== null) return report.refusal;
  if (!report.converted) return report.detection.native ? 'this is the native format, so there is nothing to convert' : '';
  const takes = report.episodes.length === 1 ? '1 episode' : `${report.episodes.length} episodes`;
  const parts = [formatName(report.format), takes, `${report.frames} frames`];
  if (report.holes.length > 0) parts.push(report.holes.length === 1 ? '1 hole' : `${report.holes.length} holes`);
  return parts.join(' \u00b7 ');
}

/** `2 mapped · 1 hole · 1 part of the folder ignored`, for the head of the card. */
export function countLine(report: IntakeReport): string {
  const mapped = report.fields.length === 1 ? '1 field mapped' : `${report.fields.length} fields mapped`;
  const holes = report.holes.length === 1 ? '1 hole' : `${report.holes.length} holes`;
  const ignored = report.ignored.length === 1 ? '1 part ignored' : `${report.ignored.length} parts ignored`;
  return `${mapped} \u00b7 ${holes} \u00b7 ${ignored}`;
}

/**
 * What the gates found, in a sentence.
 *
 * The checks run over the converted table by the audit's own code, so this line is a reading of the
 * audit's report rather than a second opinion: `the six checks ran over 1 episode and flagged 3
 * frames`, or, when nothing fired, the sentence that says so about the checks that could run.
 */
export function checksLine(checks: IntakeChecks): string {
  const episodes = checks.episodes === 1 ? '1 episode' : `${checks.episodes} episodes`;
  const scope = checks.complete ? episodes : `${episodes} of the ones its budget reached`;
  if (checks.total === 0) return `the six checks ran over ${scope} and flagged nothing`;
  const kinds = Object.entries(checks.byKind)
    .filter(([, count]) => count > 0)
    .map(([kind, count]) => `${count} ${kind}`);
  return `the six checks ran over ${scope} and flagged ${checks.total}: ${kinds.join(', ')}`;
}
