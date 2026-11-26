import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Rig } from './agent';
import type { RigRecord } from '../../shared/rig';
import { PROBE_COLUMNS, probeRig, type ProbeEpisode, type ProbeRecord, type ProbeSampler } from '../../shared/probe';

/**
 * A probe in its own process against whatever is driving the arm.
 *
 * It runs beside a take rather than through the training loop: reset, step, read the environment's
 * own success predicate, and write one row per step in the dataset's own schema so Visualise opens
 * the episodes unchanged. What it does *not* do is decide what drives the arm. That is the sampler,
 * and the record carries the sampler's kind so a mark on the curve can never be mistaken for a
 * checkpoint that was never loaded.
 */
export interface Sampler {
  readonly id: string;
  readonly label: string;
  readonly kind: ProbeSampler['kind'];
  /** The action this sampler would take from an observation, in the rig's own units. */
  act(observation: readonly number[], step: number, episode: number): readonly number[];
}

/**
 * The stand-in every probe on this machine uses until a checkpoint is loaded.
 *
 * It steers the effector toward the middle of the arena at a fixed fraction of the distance, which
 * is enough to exercise the harness end to end — resets, steps, the success predicate, the rows — and
 * is *not* a policy. Its kind is `scripted`, so a probe that ran on it says `not a checkpoint, so this
 * measures the harness rather than a policy` on its own mark.
 */
export const scriptedPushSampler: Sampler = {
  id: 'scripted-push',
  label: 'push toward the arena centre',
  kind: 'scripted',
  act: (observation) => {
    const x = observation[0] ?? 0;
    const y = observation[1] ?? 0;
    return [x + (256 - x) * 0.25, y + (256 - y) * 0.25];
  },
};

export interface ProbeRequest {
  readonly rig: Rig;
  readonly record: RigRecord;
  readonly sampler: Sampler;
  readonly task: string;
  readonly checkpoint: string | null;
  readonly episodes: number;
  readonly stepsPerEpisode: number;
  /** Where the probe record and its episode rows are written. */
  readonly directory: string;
  readonly now?: () => Date;
}

/**
 * Take the episodes and write the record.
 *
 * The step count is bounded and the loop is sequential on purpose: a probe that ran its episodes in
 * parallel would disturb the loop it is meant to be invisible to, and the whole point of taking this
 * without waiting for a scheduled evaluation is that it costs the machine almost nothing.
 */
export async function runProbe(request: ProbeRequest): Promise<ProbeRecord> {
  const now = request.now ?? (() => new Date());
  const startedAt = now().toISOString();
  const probeId = `probe-${startedAt.replace(/[-:.TZ]/g, '').slice(0, 14)}`;
  const episodes: ProbeEpisode[] = [];

  for (let index = 0; index < request.episodes; index += 1) {
    const episodeStart = Date.now();
    const reset = await request.rig.reset();
    if (!reset.ok) {
      throw new Error(`the probe could not reset before episode ${index + 1}: ${reset.refusal}`);
    }
    let steps = 0;
    let coverage: number | null = null;
    let success = false;
    for (let step = 0; step < request.stepsPerEpisode; step += 1) {
      // The state is read *before* the action, so a step the environment has already called done ends
      // the episode there rather than driving one more action into a finished task — which would
      // report a longer episode than the environment measured.
      const state = await request.rig.state();
      if (!state.ok) throw new Error(`the probe lost the rig at episode ${index + 1}, step ${step}: ${state.refusal}`);
      coverage = state.value.coverage ?? coverage;
      if (state.value.succeeded === true) {
        success = true;
        break;
      }
      const action = request.sampler.act([...state.value.joints], step, index);
      const acted = await request.rig.act({ joints: [...action] });
      if (!acted.ok) throw new Error(`the probe's action was refused at episode ${index + 1}, step ${step}: ${acted.refusal}`);
      steps += 1;
    }
    episodes.push({ index, steps, success, coverage, ms: Date.now() - episodeStart });
  }

  const successes = episodes.filter((episode) => episode.success).length;
  const record: ProbeRecord = {
    version: 1,
    probeId,
    checkpoint: request.checkpoint,
    task: request.task,
    sampler: { id: request.sampler.id, label: request.sampler.label, kind: request.sampler.kind },
    episodes,
    trials: episodes.length,
    successes,
    startedAt,
    finishedAt: now().toISOString(),
    schema: 'lerobot',
    columns: [...PROBE_COLUMNS],
    rig: probeRig(request.record),
  };

  await mkdir(request.directory, { recursive: true });
  await writeFile(path.join(request.directory, `${probeId}.json`), `${JSON.stringify(record, null, 2)}\n`);
  return record;
}
