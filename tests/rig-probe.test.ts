// @vitest-environment node
/**
 * The probe, exercised without python and without a policy.
 *
 * Both absences are the point. The rig is a scripted transport, so a probe can be run in a suite on
 * a machine where `gym_pusht` is not installed; the sampler is the scripted stand-in, so every
 * assertion about the sampler's label is an assertion that a stand-in cannot pass itself off as a
 * checkpoint.
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LineRig, type Rig, type RigState, type RigTransport } from '../src/main/rig/agent';
import { runProbe, scriptedPushSampler, type Sampler } from '../src/main/rig/probe';
import { collectRig } from '../src/main/rig/index';
import { emptyDevice, type RigRecord } from '../src/shared/rig';
import { markRadius, probeLine, probeVerdict, samplerLine, successStrip } from '../src/shared/probe';

/**
 * A rig whose episodes succeed after a scripted number of steps.
 *
 * The state's coverage and success come from the rig's own counters here exactly as the simulator
 * reports them, so the probe is judged on what the environment says rather than on what the probe
 * would like to be true.
 */
function scriptedRig(succeedOnEpisode: (episode: number) => number | null): { rig: Rig; actions: number[][] } {
  const actions: number[][] = [];
  let episode = 0;
  let step = 0;
  const state = (): RigState => {
    // The rig counts from one and the probe counts from zero; the fake's script is written in the
    // probe's own numbering so a reader of the test does not have to translate.
    const doneAt = succeedOnEpisode(Math.max(0, episode - 1));
    const succeeded = doneAt !== null && step >= doneAt;
    return {
      at: step * 50,
      joints: [256, 256],
      gripper: null,
      episode,
      frame: null,
      framesProduced: 0,
      framesDropped: 0,
      periods: [50],
      coverage: succeeded ? 1 : 0.2,
      succeeded,
      reset: null,
    };
  };
  const transport: RigTransport = {
    ready: Promise.resolve(),
    write(line) {
      const command = JSON.parse(line) as { id: number; op: string } & Record<string, unknown>;
      const reply = (fields: Record<string, unknown>) => {
        queueMicrotask(() => {
          for (const listener of listeners) listener(JSON.stringify({ id: command.id, ...fields }));
        });
      };
      if (command.op === 'state') reply({ kind: 'state', ...state() });
      else if (command.op === 'act') {
        actions.push(command['action'] as number[]);
        step += 1;
        reply({ kind: 'acted', accepted: true, action: command['action'] });
      } else if (command.op === 'reset') {
        episode += 1;
        step = 0;
        reply({ kind: 'reset', episode, pose: [256, 256], approachSteps: 0, gripperOpen: null, progress: 0, stage: 'returning', done: false });
      } else reply({ kind: 'refused', reason: `no script for ${command.op}` });
    },
    onLine(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onExit() {
      return () => undefined;
    },
    stop() {
      for (const listener of exits) listener('stopped');
    },
  };
  const listeners = new Set<(line: string) => void>();
  const exits = new Set<(reason: string) => void>();
  return { rig: new LineRig(transport, { name: 'simulator', simulation: true }), actions };
}

async function record(): Promise<RigRecord> {
  return collectRig({ attemptId: null, python: null, device: emptyDevice(), kind: 'simulated', now: new Date('2026-11-26T00:00:00.000Z') });
}

describe('the probe', () => {
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'kepler-probe-'));
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('takes the episodes, counts what the environment called a success, and writes its record', async () => {
    const { rig } = scriptedRig((episode) => (episode % 2 === 0 ? 3 : null));
    const probe = await runProbe({
      rig,
      record: await record(),
      sampler: scriptedPushSampler,
      task: 'push the T block to the target',
      checkpoint: null,
      episodes: 4,
      stepsPerEpisode: 6,
      directory,
      now: () => new Date('2026-11-26T12:00:00.000Z'),
    });

    expect(probe.trials).toBe(4);
    expect(probe.successes).toBe(2);
    expect(probe.episodes.map((episode) => episode.success)).toEqual([true, false, true, false]);
    expect(probe.episodes[0]?.steps).toBe(3);
    expect(probe.episodes[1]?.steps).toBe(6);
    expect(probe.sampler.kind).toBe('scripted');
    expect(probe.schema).toBe('lerobot');
    expect(probe.columns).toContain('success');

    const written = JSON.parse(await readFile(path.join(directory, `${probe.probeId}.json`), 'utf8')) as typeof probe;
    expect(written.trials).toBe(4);
    expect(written.rig.kind).toBe('simulated');
  });

  it('never lets a scripted sampler read as a checkpoint', async () => {
    const { rig } = scriptedRig(() => 2);
    const probe = await runProbe({
      rig,
      record: await record(),
      sampler: scriptedPushSampler,
      task: 'push',
      checkpoint: null,
      episodes: 2,
      stepsPerEpisode: 4,
      directory,
    });
    expect(probeLine(probe)).toContain('not a checkpoint');
    expect(probeVerdict(probe)).toContain('measures the harness rather than a policy');
    expect(samplerLine(probe.sampler, null)).toContain('scripted');
  });

  it('says a checkpoint ran when a policy sampler ran, and names it', async () => {
    const { rig } = scriptedRig(() => 1);
    const policy: Sampler = { id: 'act-1000', label: 'act-1000', kind: 'policy', act: () => [256, 256] };
    const probe = await runProbe({
      rig,
      record: await record(),
      sampler: policy,
      task: 'push',
      checkpoint: 'outputs/train/2026-11-26/checkpoints/last/pretrained_model',
      episodes: 1,
      stepsPerEpisode: 2,
      directory,
    });
    expect(probeLine(probe)).toContain('checkpoint outputs/train');
    expect(probeLine(probe)).not.toContain('not a checkpoint');
  });

  it('sizes the mark by trial count, on the square root rather than the count', () => {
    const small = markRadius(5);
    const large = markRadius(20);
    expect(large).toBeGreaterThan(small);
    expect(large).toBeLessThan(small * 3);
    expect(markRadius(0)).toBe(markRadius(1));
  });

  it('gives the hover one colour per episode in the order they were taken', async () => {
    const { rig } = scriptedRig((episode) => (episode === 1 ? 2 : null));
    const probe = await runProbe({
      rig,
      record: await record(),
      sampler: scriptedPushSampler,
      task: 'push',
      checkpoint: null,
      episodes: 3,
      stepsPerEpisode: 3,
      directory,
    });
    expect(successStrip(probe)).toEqual([
      { index: 0, success: false },
      { index: 1, success: true },
      { index: 2, success: false },
    ]);
  });

  it('refuses to report a rate over no episodes', async () => {
    const { rig } = scriptedRig(() => null);
    const probe = await runProbe({
      rig,
      record: await record(),
      sampler: scriptedPushSampler,
      task: 'push',
      checkpoint: null,
      episodes: 0,
      stepsPerEpisode: 3,
      directory,
    });
    expect(probeVerdict(probe)).toContain('took no episodes');
    expect(probeLine(probe)).not.toContain('%');
  });

  it('fails loudly when the rig loses the link mid-probe rather than writing a confident number', async () => {
    const transport: RigTransport = {
      ready: Promise.resolve(),
      write(line) {
        const command = JSON.parse(line) as { id: number; op: string };
        queueMicrotask(() => {
          for (const listener of listeners) {
            listener(JSON.stringify({ id: command.id, kind: 'refused', reason: 'the rig is gone' }));
          }
        });
      },
      onLine(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      onExit() {
        return () => undefined;
      },
      stop() {
        return undefined;
      },
    };
    const listeners = new Set<(line: string) => void>();
    await expect(
      runProbe({
        rig: new LineRig(transport, { name: 'simulator', simulation: true }),
        record: await record(),
        sampler: scriptedPushSampler,
        task: 'push',
        checkpoint: null,
        episodes: 1,
        stepsPerEpisode: 2,
        directory,
      }),
    ).rejects.toThrow('could not reset');
  });
});
