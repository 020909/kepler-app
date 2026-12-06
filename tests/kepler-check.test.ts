// @vitest-environment node
/**
 * `kepler check`: the CLI contract, run as a process rather than called as a function.
 *
 * The contract is the exit code and the two streams. A CI job reads stdout, a person reads stderr,
 * and a clean run that prints a warning into stderr fails a pipeline that treats stderr as an error.
 * So each test spawns the real file, with the real type-stripping flag, and asserts all three.
 */
import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const CLI = path.resolve(import.meta.dirname, '..', 'bin', 'kepler-check.mjs');
const made: string[] = [];

async function folder(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'kepler-check-'));
  made.push(dir);
  return dir;
}

afterEach(async () => {
  for (const dir of made.splice(0)) await rm(dir, { recursive: true, force: true });
});

interface Run {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

async function check(args: readonly string[], plain = false): Promise<Run> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      plain
        ? [CLI, 'check', ...args]
        : ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', CLI, 'check', ...args],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => { stdout += chunk.toString(); });
    child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString(); });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

const CLEAN_AUDIT = {
  episodes: [
    {
      fps: 30,
      timestamps: [0, 1 / 30, 2 / 30, 3 / 30],
      /** One moving joint: a second channel held still would be (correctly) flagged by the store check. */
      states: [[0], [0.1], [0.2], [0.3]],
      actions: [[0], [0.1], [0.2], [0.3]],
    },
  ],
};

const BAD_AUDIT = {
  episodes: [
    {
      fps: 30,
      timestamps: [0, 1 / 30, 2 / 30, 3 / 30],
      states: [[0, 0], [0, 0], [0, 0], [0, 0]],
      actions: [[0, 0], [0, 0], [0, 0], [0, 0]],
    },
  ],
};

const CLEAN_PHYSICS = [
  { phase: 'demonstration', episode: 0, frame: 0, time: 0, cup: [0, 0, 0], tool: [0, 0, 0], events: [] },
  { phase: 'demonstration', episode: 0, frame: 1, time: 0.033, cup: [0.001, 0, 0], tool: [0, 0, 0], events: [] },
  { phase: 'demonstration', episode: 0, frame: 2, time: 0.066, cup: [0.002, 0, 0], tool: [0, 0, 0], events: [] },
].map((row) => JSON.stringify(row)).join('\n');

const BAD_PHYSICS = [
  { phase: 'demonstration', episode: 0, frame: 0, time: 0, cup: [0, 0, 0], tool: [0, 0, 0], events: [] },
  { phase: 'demonstration', episode: 0, frame: 1, time: 0.033, cup: [0.3, 0, 0], tool: [0, 0, 0], events: [] },
].map((row) => JSON.stringify(row)).join('\n');

describe('kepler check audit', () => {
  it('exits 0 with one JSON object and an empty stderr when nothing is wrong', async () => {
    const dir = await folder();
    const file = path.join(dir, 'episodes.json');
    await writeFile(file, JSON.stringify(CLEAN_AUDIT));
    const run = await check(['audit', '--root', file, '--json']);
    expect(run.code).toBe(0);
    expect(run.stderr).toBe('');
    expect(run.stdout.trim().split('\n')).toHaveLength(1);
    const answer = JSON.parse(run.stdout) as { kind: string; findings: unknown[]; episodes: number; frames: number };
    expect(answer.kind).toBe('audit');
    expect(answer.findings).toEqual([]);
    expect(answer.episodes).toBe(1);
    expect(answer.frames).toBe(4);
  });

  it('exits 1 and names the frame when a recording is stalled', async () => {
    const dir = await folder();
    const file = path.join(dir, 'episodes.json');
    await writeFile(file, JSON.stringify(BAD_AUDIT));
    const run = await check(['audit', '--root', file, '--json']);
    expect(run.code).toBe(1);
    expect(run.stderr).toBe('');
    const answer = JSON.parse(run.stdout) as { findings: { kind: string; frame: number | null; detail: string }[] };
    expect(answer.findings.some((finding) => finding.kind === 'stall')).toBe(true);
    expect(answer.findings[0]?.frame).not.toBeNull();
    expect(answer.findings[0]?.detail).toContain('frame');
  });

  it('checks declared joint limits as well as the stored checks', async () => {
    const dir = await folder();
    const file = path.join(dir, 'episodes.json');
    await writeFile(
      file,
      JSON.stringify({
        ...CLEAN_AUDIT,
        jointLimits: { lower: [-1], upper: [0.15] },
      }),
    );
    const run = await check(['audit', '--root', file, '--json']);
    expect(run.code).toBe(1);
    const answer = JSON.parse(run.stdout) as { findings: { kind: string; episode: number; detail: string }[] };
    expect(answer.findings.some((finding) => finding.kind === 'joint-limit' && finding.episode === 0)).toBe(true);
    expect(answer.findings.find((finding) => finding.kind === 'joint-limit')?.detail).toContain('outside its declared range');
  });
});

describe('kepler check physics', () => {
  it('exits 0 for a smooth step log and prints nothing to stderr', async () => {
    const dir = await folder();
    const file = path.join(dir, 'steps.jsonl');
    await writeFile(file, `${CLEAN_PHYSICS}\n`);
    const run = await check(['physics', '--root', file, '--json']);
    expect(run.code).toBe(0);
    expect(run.stderr).toBe('');
    const answer = JSON.parse(run.stdout) as { kind: string; findings: unknown[]; rows: number };
    expect(answer).toMatchObject({ kind: 'physics', findings: [], rows: 3 });
  });

  it('exits 1 for a teleport and a velocity spike', async () => {
    const dir = await folder();
    const file = path.join(dir, 'steps.jsonl');
    await writeFile(file, `${BAD_PHYSICS}\n`);
    const run = await check(['physics', '--root', file, '--json']);
    expect(run.code).toBe(1);
    expect(run.stderr).toBe('');
    const answer = JSON.parse(run.stdout) as { findings: { check: string; frame: number }[] };
    expect(answer.findings.map((finding) => finding.check)).toEqual(expect.arrayContaining(['teleport', 'velocity-spike']));
    expect(answer.findings[0]?.frame).toBe(1);
  });

  it('reads every .jsonl under a folder', async () => {
    const dir = await folder();
    await writeFile(path.join(dir, 'a.jsonl'), `${CLEAN_PHYSICS.split('\n')[0]}\n`);
    await writeFile(path.join(dir, 'b.jsonl'), `${CLEAN_PHYSICS.split('\n').slice(1).join('\n')}\n`);
    const run = await check(['physics', '--root', dir, '--json']);
    expect(run.code).toBe(0);
    const answer = JSON.parse(run.stdout) as { files: number; rows: number };
    expect(answer.files).toBe(2);
    expect(answer.rows).toBe(3);
  });
});

describe('kepler check diff', () => {
  it('exits 0 when the candidate is not worse, with rates in the JSON', async () => {
    const dir = await folder();
    const baseline = path.join(dir, 'a.json');
    const candidate = path.join(dir, 'b.json');
    await writeFile(baseline, JSON.stringify({ successes: 20, episodes: 50 }));
    await writeFile(candidate, JSON.stringify({ successes: 25, episodes: 50 }));
    const run = await check(['diff', baseline, candidate, '--json']);
    expect(run.code).toBe(0);
    expect(run.stderr).toBe('');
    const answer = JSON.parse(run.stdout) as {
      kind: string;
      baseline: { rate: number };
      candidate: { rate: number };
      deltaPoints: number;
    };
    expect(answer.kind).toBe('diff');
    expect(answer.baseline.rate).toBeCloseTo(0.4);
    expect(answer.candidate.rate).toBeCloseTo(0.5);
    expect(answer.deltaPoints).toBeCloseTo(10);
  });

  it('exits 1 when the candidate is worse', async () => {
    const dir = await folder();
    const baseline = path.join(dir, 'a.json');
    const candidate = path.join(dir, 'b.json');
    await writeFile(baseline, JSON.stringify({ successes: 30, episodes: 50 }));
    await writeFile(candidate, JSON.stringify({ successes: 20, episodes: 50 }));
    const run = await check(['diff', baseline, candidate, '--json']);
    expect(run.code).toBe(1);
    expect(JSON.parse(run.stdout).deltaPoints).toBeCloseTo(-20);
  });

  it('refuses a score that cannot be a count, and an unreadable file, with exit 3', async () => {
    const dir = await folder();
    const bad = path.join(dir, 'bad.json');
    const missing = path.join(dir, 'missing.json');
    await writeFile(bad, JSON.stringify({ successes: 51, episodes: 50 }));
    const over = await check(['diff', bad, bad, '--json']);
    expect(over.code).toBe(3);
    expect(over.stdout).toBe('');
    expect(over.stderr).toContain('successes');

    const absent = await check(['diff', missing, missing, '--json']);
    expect(absent.code).toBe(3);
    expect(absent.stdout).toBe('');
    expect(absent.stderr).not.toBe('');
  });
});

describe('kepler check plans', () => {
  it('prints a surgery plan without writing anything', async () => {
    const dir = await folder();
    const file = path.join(dir, 'surgery.json');
    await writeFile(file, JSON.stringify({ source: path.join(dir, 'source'), episodes: [2] }));
    const run = await check(['surgery', '--root', file, '--json']);
    expect(run.code).toBe(0);
    expect(run.stderr).toBe('');
    const answer = JSON.parse(run.stdout) as { kind: string; target: string; command: string; provenance: { format: string } };
    expect(answer.kind).toBe('surgery');
    expect(path.dirname(answer.target)).toBe(dir);
    expect(answer.target).not.toBe(path.join(dir, 'source'));
    expect(answer.command).toContain('lerobot-edit-dataset');
    expect(answer.provenance.format).toBe('kepler-surgery-v1');
  });

  it('prints the two cluster files and three commands without starting a job', async () => {
    const dir = await folder();
    const file = path.join(dir, 'cluster.json');
    await writeFile(
      file,
      JSON.stringify({
        kind: 'newton',
        jobName: 'push-t',
        host: 'gpu-box',
        workspace: '/home/lab/kepler',
        module: 'newton.train',
      }),
    );
    const run = await check(['cluster', '--root', file, '--json']);
    expect(run.code).toBe(0);
    expect(run.stderr).toBe('');
    const answer = JSON.parse(run.stdout) as { kind: string; files: { name: string }[]; commands: string[]; refused: boolean };
    expect(answer).toMatchObject({ kind: 'cluster', refused: false });
    expect(answer.files.map((one) => one.name)).toEqual(['kepler-push-t/cluster.json', 'kepler-push-t/launch.sh']);
    expect(answer.commands).toHaveLength(3);
    expect(answer.commands[0]).toContain('ssh gpu-box');
  });

  it('refuses a cluster spec with no host and says why', async () => {
    const dir = await folder();
    const file = path.join(dir, 'cluster.json');
    await writeFile(file, JSON.stringify({ kind: 'newton', jobName: 'push-t', workspace: '/home/lab/kepler', module: 'newton.train' }));
    const run = await check(['cluster', '--root', file, '--json']);
    expect(run.code).toBe(1);
    expect(run.stderr).toBe('');
    const answer = JSON.parse(run.stdout) as { refused: boolean; sentence: string };
    expect(answer.refused).toBe(true);
    expect(answer.sentence).not.toBe('');
  });
});

describe('the usage contract', () => {
  it('exits 3 and prints usage for no command or an unknown flag', async () => {
    const none = await check([]);
    expect(none.code).toBe(3);
    expect(none.stderr).toContain('audit, physics or diff');
    const unknown = await check(['audit', '--root', 'x', '--wat']);
    expect(unknown.code).toBe(3);
    expect(unknown.stderr).toContain('unknown flag');
  });

  it('runs audit under plain Node, without the type-stripping flag', async () => {
    const dir = await folder();
    const file = path.join(dir, 'episodes.json');
    await writeFile(file, JSON.stringify(CLEAN_AUDIT));
    const run = await check(['audit', '--root', file, '--json'], true);
    expect(run.code).toBe(0);
    expect(run.stderr).toBe('');
    expect(JSON.parse(run.stdout).findings).toEqual([]);
  });

  it('accepts one positional audit file as well as --root', async () => {
    const dir = await folder();
    const file = path.join(dir, 'episodes.json');
    await writeFile(file, JSON.stringify(CLEAN_AUDIT));
    const run = await check(['audit', file]);
    expect(run.code).toBe(0);
    expect(run.stdout).toContain('no findings');
    expect(run.stderr).toBe('');
  });
});
