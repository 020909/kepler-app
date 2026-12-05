/**
 * Your own evaluation, judged by Kepler (K31): any framework, any simulator, any robot.
 *
 * A team already has an eval script. Kepler runs it per checkpoint with four placeholders filled:
 *
 *   {checkpoint}  the checkpoint's path (on the machine that runs the command)
 *   {out}         a folder the command writes into
 *   {episodes}    episodes to run
 *   {seed}        the first seed (episode i uses seed + i, so two checkpoints meet the same starts)
 *
 * and reads back `{out}/kepler_rows.jsonl`, one JSON object per episode:
 *
 *   {"task": "pick-cube", "episode": 0, "seed": 1000, "success": true, "reward": 0.8}
 *
 * (`success` may be a number; 0.5 or more is a success). Kepler then scores it like any run: the
 * interval clustered by task, and the comparison with the previous checkpoint paired on
 * (task, seed). The command runs on this machine, or over SSH on the machine that holds the
 * checkpoints, with keys only.
 */
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { EpisodeRow } from '../model-test/score.ts';
import { SSH_HOST_PATTERN } from '../remote/ssh.ts';

export interface CommandEval {
  readonly command: string;
  readonly host: string | null;
  readonly episodes: number;
  readonly seed: number;
  /** What the results are called, which is also how two runs are known to be comparable. */
  readonly name: string;
  /** The `ssh` program; a test passes the stand-in. */
  readonly ssh?: string;
}

export const COMMAND_BENCHMARK = (name: string): string => `custom:${name}`;

export function commandRefusal(spec: Pick<CommandEval, 'command' | 'host' | 'name'>): string | null {
  if (!spec.command.includes('{checkpoint}') || !spec.command.includes('{out}')) return 'The eval command must use {checkpoint} and {out}, so Kepler can point it at each checkpoint and find its rows.';
  if (spec.command.length > 2000 || /[\n\0]/.test(spec.command)) return 'The eval command must be one line.';
  if (spec.host !== null && !SSH_HOST_PATTERN.test(spec.host)) return `"${spec.host}" is not an SSH host Kepler will use: give an alias from ~/.ssh/config or user@name`;
  if (!/^[\w.:-]{1,64}$/.test(spec.name)) return 'Name the evaluation with letters, digits, dots, colons or dashes.';
  return null;
}

const quote = (value: string): string => `'${value.replace(/'/g, `'\\''`)}'`;

function fill(command: string, values: { checkpoint: string; out: string; episodes: number; seed: number }): string {
  return command
    .replaceAll('{checkpoint}', quote(values.checkpoint))
    .replaceAll('{out}', values.out.startsWith('"') ? values.out : quote(values.out))
    .replaceAll('{episodes}', String(values.episodes))
    .replaceAll('{seed}', String(values.seed));
}

function run(argv: readonly string[], timeoutMs: number): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(argv[0]!, argv.slice(1), { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString('utf8')));
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString('utf8')));
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ code: 127, stdout, stderr: error.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

/** The team's rows as Kepler's, every line checked; a line Kepler cannot read refuses the run. */
export function rowsFrom(text: string): EpisodeRow[] {
  const rows: EpisodeRow[] = [];
  const seen = new Set<string>();
  for (const [index, line] of text.split('\n').entries()) {
    if (line.trim() === '') continue;
    let value: Record<string, unknown>;
    try {
      value = JSON.parse(line) as Record<string, unknown>;
    } catch {
      throw new Error(`kepler_rows.jsonl line ${String(index + 1)} is not JSON`);
    }
    const episode = Number(value['episode']);
    const success = value['success'];
    if (!Number.isInteger(episode) || episode < 0) throw new Error(`kepler_rows.jsonl line ${String(index + 1)} has no whole-number episode`);
    if (typeof success !== 'boolean' && typeof success !== 'number') throw new Error(`kepler_rows.jsonl line ${String(index + 1)} has no success`);
    const task = typeof value['task'] === 'string' && value['task'] !== '' ? value['task'] : 'task';
    const seed = Number.isInteger(value['seed']) ? (value['seed'] as number) : episode;
    const key = `${task}/${String(seed)}`;
    if (seen.has(key)) throw new Error(`kepler_rows.jsonl reports ${task} seed ${String(seed)} twice`);
    seen.add(key);
    const reward = typeof value['reward'] === 'number' ? value['reward'] : typeof success === 'number' ? success : success ? 1 : 0;
    rows.push({ label: 'a', task_group: task, task_id: 0, episode, seed, success: typeof success === 'number' ? success >= 0.5 : success, sum_reward: reward, max_reward: reward, video: null });
  }
  if (rows.length === 0) throw new Error('kepler_rows.jsonl has no episodes');
  return rows;
}

/**
 * Run the command for one checkpoint and write a result folder Kepler scores: run.json,
 * kepler_episodes.json and a summary in the shape the scorer cross-checks.
 */
export async function runCommandEval(spec: CommandEval, checkpoint: string, folder: string, runId: string, modelName: string): Promise<{ rows: EpisodeRow[]; log: string }> {
  const refused = commandRefusal(spec);
  if (refused !== null) throw new Error(refused);
  await mkdir(path.join(folder, 'runs', 'a', 'round-0'), { recursive: true });
  let text: string;
  let log: string;
  if (spec.host === null) {
    const out = path.join(folder, 'out');
    await mkdir(out, { recursive: true });
    const done = await run(['bash', '-lc', fill(spec.command, { checkpoint, out, episodes: spec.episodes, seed: spec.seed })], 6 * 3600_000);
    log = `${done.stdout}\n--- stderr ---\n${done.stderr}`;
    if (done.code !== 0) throw new Error(`the eval command exited ${String(done.code)}: ${done.stderr.trim().split('\n').pop() ?? ''}`);
    text = await readFile(path.join(out, 'kepler_rows.jsonl'), 'utf8').catch(() => {
      throw new Error('the eval command finished without writing {out}/kepler_rows.jsonl');
    });
  } else {
    const dir = `$HOME/.kepler-jobs/${runId.replace(/[^\w.-]/g, '-')}`;
    const command = fill(spec.command, { checkpoint, out: `"${dir}/out"`, episodes: spec.episodes, seed: spec.seed });
    const ssh = [spec.ssh ?? 'ssh', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', spec.host];
    const done = await run([...ssh, `mkdir -p "${dir}/out" && cd "${dir}" && ${command}`], 6 * 3600_000);
    log = `${done.stdout}\n--- stderr ---\n${done.stderr}`;
    if (done.code !== 0) throw new Error(`the eval command exited ${String(done.code)} on ${spec.host}: ${done.stderr.trim().split('\n').pop() ?? ''}`);
    const read = await run([...ssh, `cat "${dir}/out/kepler_rows.jsonl"`], 120_000);
    if (read.code !== 0) throw new Error(`the eval command finished on ${spec.host} without writing {out}/kepler_rows.jsonl`);
    text = read.stdout;
  }
  await writeFile(path.join(folder, 'eval.log'), log);
  const rows = rowsFrom(text);
  const successes = rows.filter((row) => row.success).length;
  await writeFile(
    path.join(folder, 'run.json'),
    `${JSON.stringify(
      {
        run: runId,
        status: 'done',
        config: {
          pin: 'command',
          seed: spec.seed,
          episodesPerTask: spec.episodes,
          benchmark: { id: COMMAND_BENCHMARK(spec.name) },
          models: [{ label: 'a', id: modelName, revision: `checkpoint:${checkpoint}`, name: modelName }],
        },
        stop: null,
        source: { kind: 'command', command: spec.command, host: spec.host, checkpoint },
      },
      null,
      2,
    )}\n`,
  );
  await writeFile(path.join(folder, 'kepler_episodes.json'), `${JSON.stringify({ version: 1, run: runId, rows }, null, 2)}\n`);
  await writeFile(path.join(folder, 'runs', 'a', 'round-0', 'eval_info.json'), `${JSON.stringify({ overall: { n_success: successes, n_episodes: rows.length }, source: 'command' }, null, 2)}\n`);
  return { rows, log };
}
