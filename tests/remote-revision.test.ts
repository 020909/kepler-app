// @vitest-environment node
/**
 * The remote fit's own facts: the revision it ran, what it cost, the session it was allowed, and
 * what a second remote would refuse with.
 *
 * Nothing here needs a GPU, a token or a network. What it does need is the interpreter, for the two
 * places where the honest answer is "the trainer really wrote this": the normalisation statistics
 * beside a checkpoint, and the revision stored in the record. Both come from running
 * `sim/train.py` on a small fixture, and both skip with a named reason when there is no interpreter
 * rather than passing quietly.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { PUSHED_ROLLOUT, PUSHED_TRAINER, codeRevision, revisionSentence, sha256Of } from '../src/main/remote/revision.ts';
import { CHECKPOINT_EVERY_MINUTES, SESSION_CAP_MINUTES, lastCheckpointUnderCap, sessionDecision, sessionPlan } from '../src/main/remote/session.ts';
import { COST_RECORD, costLine, writeCostLine } from '../src/main/remote/cost.ts';
import { SSH_STATUS, probeSshTarget, sshStatusSentence } from '../src/main/remote/ssh.ts';
import { NORM_STATS_FILE, parseNormStats, readNormStatsBeside, verifyNormStats, normSentence } from '../src/main/remote/norm.ts';
import type { FeatureStats } from '../src/main/data/datasets.ts';
import { fitKernelSource } from '../src/main/remote/kaggle.ts';

const ROOT = path.resolve(__dirname, '..');
const PYTHON = process.env.KEPLER_PYTHON ?? path.join(ROOT, '.venv', 'bin', 'python');
const hasPython = existsSync(PYTHON) && (() => {
  try {
    execFileSync(PYTHON, ['-c', 'import numpy'], { timeout: 20_000, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

const trainerText = readFileSync(path.join(ROOT, 'sim', 'train.py'), 'utf8');
const rolloutText = readFileSync(path.join(ROOT, 'sim', 'rollout.py'), 'utf8');

const scratch: string[] = [];
const scratchDir = (): string => {
  const dir = mkdtempSync(path.join(tmpdir(), 'kepler-remote-facts-'));
  scratch.push(dir);
  return dir;
};

afterEach(() => {
  for (const dir of scratch.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('K10.3 the revision a remote fit ran', () => {
  it('digests the exact text that is pushed, and the same code twice is one revision', () => {
    const first = codeRevision([
      { path: PUSHED_TRAINER, text: trainerText },
      { path: PUSHED_ROLLOUT, text: rolloutText },
    ]);
    const second = codeRevision([
      { path: PUSHED_ROLLOUT, text: rolloutText },
      { path: PUSHED_TRAINER, text: trainerText },
    ]);
    expect(first.hash).toBe(second.hash);
    expect(first.hash).toMatch(/^[0-9a-f]{16}$/);
    const trainerEntry = first.files.find((file) => file.path === PUSHED_TRAINER)!;
    expect(trainerEntry.sha256).toBe(sha256Of(trainerText));
    expect(trainerEntry.bytes).toBe(Buffer.byteLength(trainerText, 'utf8'));
    expect(revisionSentence(first)).toContain(PUSHED_TRAINER);
  });

  it('changes the revision when one byte of the trainer changes', () => {
    const before = codeRevision([{ path: PUSHED_TRAINER, text: trainerText }]);
    const after = codeRevision([{ path: PUSHED_TRAINER, text: `${trainerText} ` }]);
    expect(after.hash).not.toBe(before.hash);
  });

  it('makes the kernel read the pushed sim/train.py hash before it trains', () => {
    const source = fitKernelSource(
      { env: 'gym_pusht/PushT-v0', episodes: 2, seed: 1, policy: 'expert', params: {}, gpu: true },
      { rollout: rolloutText, trainer: trainerText },
    );
    const revision = codeRevision([
      { path: PUSHED_TRAINER, text: trainerText },
      { path: PUSHED_ROLLOUT, text: rolloutText },
    ]);
    expect(source).toContain(`CODE_REVISION = "${revision.hash}"`);
    expect(source).toContain(sha256Of(trainerText));
    expect(source).toContain('hashlib.sha256(pathlib.Path(_name).read_bytes()).hexdigest()');
    expect(source).toContain('--code-revision');
    expect(source).toContain('raise SystemExit(3)');
  });

  it('proves the check itself works: the same bytes pass, one changed byte refuses', () => {
    const script = [
      'import hashlib, json, pathlib, sys',
      'text = sys.argv[1]',
      'want = hashlib.sha256(text.encode()).hexdigest()',
      'path = pathlib.Path(sys.argv[2])',
      'path.write_text(sys.argv[3])',
      'got = hashlib.sha256(path.read_bytes()).hexdigest()',
      'print(json.dumps({"match": got == want}))',
    ].join('\n');
    const dir = scratchDir();
    const file = path.join(dir, 'train.py');
    const run = (body: string): boolean => {
      const out = execFileSync('python3', ['-c', script, trainerText, file, body], { encoding: 'utf8' });
      return (JSON.parse(out) as { match: boolean }).match;
    };
    expect(run(trainerText)).toBe(true);
    expect(run(`${trainerText} `)).toBe(false);
  });
});

describe('K10.8 the session cap and its checkpoints', () => {
  it('stops before the twelve hour cap with a checkpoint behind it', () => {
    const plan = sessionPlan();
    expect(plan.capMinutes).toBe(SESSION_CAP_MINUTES);
    expect(plan.checkpointEveryMinutes).toBe(CHECKPOINT_EVERY_MINUTES);
    expect(plan.stopAfterMinutes).toBeLessThan(plan.capMinutes);
    const last = lastCheckpointUnderCap({ capMinutes: SESSION_CAP_MINUTES, startedAtMs: 0 });
    expect(last.atMinutes).toBeLessThanOrEqual(plan.stopAfterMinutes);
    expect(last.count).toBeGreaterThan(0);
    expect(last.atMinutes).toBe(last.count * CHECKPOINT_EVERY_MINUTES);
  });

  it('asks for a checkpoint as the interval passes, and stops at the last one', () => {
    const plan = sessionPlan();
    const started = 1_000_000;
    const at = (minutes: number, checkpointedAt: number) =>
      sessionDecision({ startedAtMs: started, lastCheckpointAtMs: started + checkpointedAt * 60_000, checkpointsWritten: Math.floor(checkpointedAt / 30) }, plan, started + minutes * 60_000);

    expect(at(29, 0).checkpointDue).toBe(false);
    expect(at(30, 0).checkpointDue).toBe(true);
    const nearCap = at(plan.stopAfterMinutes - 1, plan.stopAfterMinutes - 30);
    expect(nearCap.stop).toBe(true);
    expect(nearCap.sentence).toContain('last this session writes');
    /** A cap that has already been crossed also stops, and says how long it ran. */
    expect(at(plan.capMinutes + 5, 0).stop).toBe(true);
  });

  it('refuses a session that is not a session', () => {
    expect(() => sessionPlan({ capMinutes: 0 })).toThrow(/not a cap/);
    expect(() => sessionPlan({ checkpointEveryMinutes: 0 })).toThrow(/every frame/);
  });

  it('the trainer takes the cap and the interval, and stops without losing its last write', () => {
    if (!hasPython) {
      console.log(`not judged: no interpreter with numpy at ${PYTHON}`);
      return;
    }
    const dir = scratchDir();
    writeTakes(dir, 6);
    const out = path.join(dir, 'checkpoint.json');
    const record = path.join(dir, 'run.json');
    /**
     * A cap of a fraction of a minute: the fit runs its epochs quickly and the cap lands inside the
     * loop, which is exactly the shape a twelve-hour cap has on a real job, at a scale a test can wait
     * for. The checkpoint must exist and the record must say the session was capped.
     */
    execFileSync(PYTHON, [path.join(ROOT, 'sim', 'train.py'), '--takes', dir, '--epochs', '40', '--out', out, '--run-record', record, '--session-cap-minutes', '0.000001', '--checkpoint-every-minutes', '0.001'], { encoding: 'utf8' });
    expect(existsSync(out)).toBe(true);
    const written = JSON.parse(readFileSync(record, 'utf8')) as { cappedAt: number | null; ranEpochs: number; sessionCapMinutes: number };
    expect(written.sessionCapMinutes).toBe(0.000001);
    expect(written.cappedAt).not.toBeNull();
    expect(written.ranEpochs).toBeLessThan(40);
    expect(written.ranEpochs).toBeGreaterThan(0);
    /** The checkpoint on disk is the last one written, which is the checkpoint the cap left behind. */
    const checkpoint = JSON.parse(readFileSync(out, 'utf8')) as { epoch: number; history: unknown[] };
    expect(checkpoint.epoch).toBe(written.ranEpochs);
  });
});

describe('K10.18 what a run cost', () => {
  it('is zero dollars and a measured number of GPU-hours', () => {
    const line = costLine({ gpuMinutes: 90, quota: { remainingHours: 28, at: '2026-12-01T00:00:00Z' } });
    expect(line.dollars).toBe(0);
    expect(line.gpuHours).toBe(1.5);
    expect(line.measuredBy).toBe('wall-clock');
    expect(line.sentence).toContain('$0.00');
    expect(line.sentence).toContain('1.50 GPU-hours');
    expect(line.sentence).toContain('26.50 of 30');
  });

  it('prefers the hours the service billed over the clock this machine kept', () => {
    const line = costLine({ gpuMinutes: 600, billedHours: 0.25 });
    expect(line.gpuHours).toBe(0.25);
    expect(line.measuredBy).toBe('service');
  });

  it('writes the line beside the run, so the record carries both numbers', async () => {
    const dir = scratchDir();
    const line = costLine({ gpuMinutes: 30 });
    const file = await writeCostLine(dir, line);
    expect(path.basename(file)).toBe(COST_RECORD);
    const record = JSON.parse(readFileSync(file, 'utf8')) as { dollars: number; gpuHours: number };
    expect(record.dollars).toBe(0);
    expect(record.gpuHours).toBe(0.5);
  });

  it('refuses a duration no run could have', () => {
    expect(() => costLine({ gpuMinutes: -1 })).toThrow(/minutes/);
    expect(() => costLine({ gpuMinutes: Number.NaN })).toThrow(/minutes/);
  });
});

describe('K10.19 the SSH rung (K31: built for model tests)', () => {
  it('refuses an empty target by naming the first missing field', () => {
    const probe = probeSshTarget({});
    expect(probe.ok).toBe(false);
    if (probe.ok) return;
    expect(probe.code).toBe('NOT_CONFIGURED');
    expect(probe.field).toBe('host');
    expect(probe.sentence).toContain('ssh.host');
  });

  it('names the next field as each one is filled', () => {
    const host = probeSshTarget({ host: 'lab.example.edu' });
    expect(host.ok).toBe(false);
    if (!host.ok && host.code === 'NOT_CONFIGURED') expect(host.field).toBe('user');
    const user = probeSshTarget({ host: 'lab.example.edu', user: 'kepler' });
    if (!user.ok && user.code === 'NOT_CONFIGURED') expect(user.field).toBe('python');
    const python = probeSshTarget({ host: 'lab.example.edu', user: 'kepler', python: '/usr/bin/python3' });
    if (!python.ok && python.code === 'NOT_CONFIGURED') expect(python.field).toBe('workspace');
  });

  // K31: the transport exists now (tests/k31-ssh-runner.test.ts runs a model test over it), so a
  // configured target is ready for model tests; fits and Slurm are still later, and the line says so.
  it('calls a configured target ready for model tests, and says fits and Slurm are later', () => {
    const probe = probeSshTarget({ host: 'lab.example.edu', user: 'kepler', python: '/usr/bin/python3', workspace: '/home/kepler' });
    expect(probe.ok).toBe(true);
    expect(probe.code).toBe('READY');
    expect(probe.sentence).toContain('model tests');
    expect(SSH_STATUS).toBe('model-tests');
    expect(sshStatusSentence()).toContain('Slurm');
    expect(sshStatusSentence()).toContain('later');
  });
});

describe('K10.6 the normalisation written beside a checkpoint', () => {
  const fixtureStates = (): { states: number[][]; actions: number[][] } => {
    const dir = scratchDir();
    writeTakes(dir, 5);
    const states: number[][] = [];
    const actions: number[][] = [];
    for (let index = 0; index < 5; index += 1) {
      const take = JSON.parse(readFileSync(path.join(dir, `episode-${String(index).padStart(4, '0')}.json`), 'utf8')) as {
        states: number[][];
        actions: number[][];
      };
      states.push(...take.states);
      actions.push(...take.actions);
    }
    return { states, actions };
  };

  it('matches the dataset\'s own mean and std on every channel', async () => {
    if (!hasPython) {
      console.log(`not judged: no interpreter with numpy at ${PYTHON}`);
      return;
    }
    const dir = scratchDir();
    writeTakes(dir, 5);
    const out = path.join(dir, 'run', 'checkpoint.json');
    mkdirSync(path.dirname(out), { recursive: true });
    execFileSync(PYTHON, [path.join(ROOT, 'sim', 'train.py'), '--takes', dir, '--epochs', '3', '--out', out], { encoding: 'utf8' });

    const normFile = path.join(path.dirname(out), NORM_STATS_FILE);
    expect(existsSync(normFile)).toBe(true);
    const reading = parseNormStats(readFileSync(normFile, 'utf8'));
    expect(reading.ok).toBe(true);
    if (!reading.ok) return;

    const rows = fixtureStates();
    /** The statistics are computed here, by this side's own code, and compared to the trainer's file. */
    const findings = verifyNormStats(reading.stats, rows);
    expect(findings).toEqual([]);

    const width = rows.states[0]!.length;
    expect(reading.stats.observation).toHaveLength(width);
    const column = rows.states.map((row) => row[0]!);
    const mean = column.reduce((sum, value) => sum + value, 0) / column.length;
    expect((await readNormStatsBeside(out)).ok).toBe(true);
    expect(Math.abs(reading.stats.observation[0]!.mean - mean)).toBeLessThan(1e-9);
    expect(normSentence(reading.stats, [])).toContain('verified');

    /** The checkpoint carries the same object, so weights without a sibling still have their stats. */
    const checkpoint = JSON.parse(readFileSync(out, 'utf8')) as { normalization?: { observation: FeatureStats[] }; codeRevision: string | null };
    expect(checkpoint.normalization?.observation[0]?.mean).toBe(reading.stats.observation[0]!.mean);
  });

  it('refuses statistics measured on another dataset', () => {
    const declared = {
      kind: 'kepler-norm-stats' as const,
      version: 1 as const,
      observation: [
        { mean: 0.5, std: 0.1, min: 0, max: 1, q01: 0, q99: 1 },
        { mean: 0.5, std: 0.1, min: 0, max: 1, q01: 0, q99: 1 },
      ],
      action: [{ mean: 0.25, std: 0.05, min: 0, max: 1, q01: 0, q99: 1 }],
      observationNames: ['observation.state'],
      source: null,
      codeRevision: null,
    };
    const rows = { states: [[0.1, 0.1], [0.3, 0.3]], actions: [[0.25], [0.25]] };
    const findings = verifyNormStats(declared, rows);
    expect(findings.length).toBeGreaterThan(0);
    expect(findings[0]!.sentence).toContain('another dataset');
    expect(normSentence(declared, findings)).toContain('does not match');
  });

  it('refuses a file with no statistics rather than defaulting them to zero', () => {
    expect(parseNormStats('{"kind":"kepler-norm-stats","version":1,"action":[{"mean":0,"std":0,"min":0,"max":0,"q01":0,"q99":0}]}')).toMatchObject({ ok: false });
    expect(parseNormStats('not json')).toMatchObject({ ok: false });
  });
});

/** A folder of takes shaped exactly like the ones a rollout writes, spread over two joints. */
function writeTakes(dir: string, episodes: number): void {
  for (let episode = 0; episode < episodes; episode += 1) {
    const steps = 12;
    const states: number[][] = [];
    const actions: number[][] = [];
    for (let step = 0; step < steps; step += 1) {
      states.push([Math.sin(step + episode) * 0.4, Math.cos(step + episode) * 0.2]);
      actions.push([Math.sin(step + episode) * 0.9, Math.cos(step + episode) * 0.9]);
    }
    writeFileSync(
      path.join(dir, `episode-${String(episode).padStart(4, '0')}.json`),
      JSON.stringify({ episode, seed: 1000 + episode, env: 'gym_pusht/PushT-v0', policy: 'expert', params: {}, success: false, coverage: 0.2, bestCoverage: 0.3, steps, reward: 0.2, states, actions }),
      'utf8',
    );
  }
}
