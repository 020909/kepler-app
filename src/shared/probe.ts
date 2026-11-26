/**
 * A probe: twenty episodes taken with whatever is driving the arm, right now, without waiting for a
 * scheduled evaluation and without disturbing anything already running.
 *
 * The spec's point is that the tracker's version of this is `log_video(video_paths[0])` — one video,
 * one camera, one episode, no comparison, no success flag. So the record here is deliberately small
 * and deliberately per episode: a success flag and a coverage reading for each, the trial count, and
 * **what drove the arm**, because a probe whose sampler is a stand-in and does not say so is the
 * quietest lie in this field. Every record carries its sampler's kind, and a scripted one says so in
 * the words a person reads on the mark.
 */
import type { RigRecord } from './rig';

/** What drove the arm during a probe. `policy` is a checkpoint; the others are not. */
export interface ProbeSampler {
  readonly id: string;
  readonly label: string;
  readonly kind: 'policy' | 'scripted' | 'simulator';
}

export interface ProbeEpisode {
  readonly index: number;
  readonly steps: number;
  readonly success: boolean;
  /** The environment's own coverage at the last step, or null when it reports none. */
  readonly coverage: number | null;
  readonly ms: number;
}

export interface ProbeRecord {
  readonly version: 1;
  readonly probeId: string;
  /** The checkpoint this probe says it ran, or null when nothing but a sampler ran. */
  readonly checkpoint: string | null;
  readonly task: string;
  readonly sampler: ProbeSampler;
  readonly episodes: readonly ProbeEpisode[];
  readonly trials: number;
  readonly successes: number;
  readonly startedAt: string;
  readonly finishedAt: string;
  /** The schema the episodes were written in, so Visualise can open them unchanged. */
  readonly schema: 'lerobot';
  /** The columns each episode row carries. */
  readonly columns: readonly string[];
  /** The rig the probe ran on, so a mark on the curve can say which machine produced it. */
  readonly rig: { readonly rigId: string; readonly kind: string; readonly recordRoot: string | null };
}

export const PROBE_COLUMNS = [
  'episode_index',
  'frame_index',
  'observation.state',
  'action',
  'task',
  'success',
  'coverage',
] as const;

/**
 * The mark's radius: marks are sized by trial count, so twenty episodes read as a bigger mark than
 * five. Square root because a mark is an area and an area that doubled with the count would make the
 * difference between twelve and twenty four trials look like four times the evidence.
 */
export function markRadius(trials: number): number {
  const bounded = Math.max(1, Math.min(400, Math.round(trials)));
  return Math.round((2 + Math.sqrt(bounded)) * 10) / 10;
}

/** The strip a hover shows: one colour per episode, in the order they were taken. */
export function successStrip(record: ProbeRecord): readonly { readonly index: number; readonly success: boolean }[] {
  return record.episodes.map((episode) => ({ index: episode.index, success: episode.success }));
}

/**
 * What the sampler is, in the words the mark carries.
 *
 * A checkpoint that ran says so; a sampler that is not a checkpoint says what it is instead, and the
 * sentence is written to be read by a person who has not opened a document.
 */
export function samplerLine(sampler: ProbeSampler, checkpoint: string | null): string {
  if (sampler.kind === 'policy') return checkpoint === null ? `policy ${sampler.label}` : `checkpoint ${checkpoint}`;
  if (sampler.kind === 'scripted') return `scripted ${sampler.label} · not a checkpoint, so this measures the harness rather than a policy`;
  return `the simulator's own sampler (${sampler.label}) · not a checkpoint, so this measures the harness rather than a policy`;
}

/** The probe as one line, which is what a mark's tooltip starts with. */
export function probeLine(record: ProbeRecord): string {
  const rate = record.trials === 0 ? null : Math.round((record.successes / record.trials) * 100);
  const sampled = `${record.trials} episode${record.trials === 1 ? '' : 's'} · ${record.successes} succeeded${rate === null ? '' : ` (${rate}%)`}`;
  return `${record.probeId} · ${sampled} · ${samplerLine(record.sampler, record.checkpoint)}`;
}

/** The rig the probe ran against, from the record the board holds. */
export function probeRig(record: RigRecord): ProbeRecord['rig'] {
  return { rigId: record.rigId, kind: record.kind, recordRoot: record.root };
}

/** The whole probe summed up for a reader who wants one sentence: rate, trials, and what ran it. */
export function probeVerdict(record: ProbeRecord): string {
  if (record.trials === 0) return 'the probe took no episodes, so it has nothing to say about this checkpoint';
  const failures = record.trials - record.successes;
  const shape = `${record.successes} of ${record.trials} succeeded, ${failures} failed`;
  return record.sampler.kind === 'policy'
    ? `${shape} against ${samplerLine(record.sampler, record.checkpoint)}`
    : `${shape}; ${samplerLine(record.sampler, record.checkpoint)}`;
}
