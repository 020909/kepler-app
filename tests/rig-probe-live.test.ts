// @vitest-environment node
/**
 * The probe against the real simulator, skipped unless someone asks for it.
 *
 * Everything else about the probe is tested against a scripted transport, which is what makes the
 * suite runnable anywhere. This file exists for the opposite reason: a probe that has never driven
 * the real process is a probe that might not. It is skipped by default because it needs `gym_pusht`
 * and a python that has it, and it runs with
 *
 *   KEPLER_LIVE_PROBE=1 KEPLER_RIG_PYTHON=<venv python> pnpm vitest run tests/rig-probe-live.test.ts
 *
 * so the numbers it prints are the ones a person can re-take rather than a claim in a commit.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LineRig, spawnRigTransport } from '../src/main/rig/agent';
import { collectRig } from '../src/main/rig/index';
import { runProbe, scriptedPushSampler } from '../src/main/rig/probe';
import { emptyDevice } from '../src/shared/rig';
import { probeLine, probeVerdict } from '../src/shared/probe';

const python = process.env['KEPLER_RIG_PYTHON'] ?? null;
const live = process.env['KEPLER_LIVE_PROBE'] === '1' && python !== null;

describe.skipIf(!live)('a probe on the live simulator', () => {
  it('takes episodes and reports what the environment said', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'kepler-live-probe-'));
    const transport = spawnRigTransport({ python: python ?? '', script: 'sim/rig.py', cwd: process.cwd() });
    const rig = new LineRig(transport, { name: 'simulator', simulation: true });
    try {
      const connected = await rig.connect();
      expect(connected.ok).toBe(true);
      const record = await runProbe({
        rig,
        record: await collectRig({ attemptId: null, python, device: emptyDevice(), kind: 'simulated', now: new Date() }),
        sampler: scriptedPushSampler,
        task: 'push the T block to the target',
        checkpoint: null,
        episodes: 3,
        stepsPerEpisode: 8,
        directory,
      });
      console.log(`live probe: ${probeLine(record)}`);
      console.log(`live probe verdict: ${probeVerdict(record)}`);
      expect(record.trials).toBe(3);
      expect(record.episodes).toHaveLength(3);
    } finally {
      transport.stop();
      await rm(directory, { recursive: true, force: true });
    }
  }, 240_000);
});
