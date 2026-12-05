import { mkdtemp, readdir, readFile, stat, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { writeArenaFolder } from '../import/isaac-arena.ts';
import { writeInspectFolder } from '../import/inspect-robots.ts';
import type { ModelTestRecord } from '../model-test/kaggle-eval.ts';
import { reportMarkdown } from '../model-test/report.ts';
import { compareModelTests, type Comparison } from '../model-test/score.ts';
import { rowsFrom } from '../watch/command-eval.ts';
import type { BenchmarkId } from '../../shared/model-test.ts';

/**
 * K31: Kepler as a CI gate. A baseline and a candidate, each in whatever shape the team's eval
 * already writes, compared on the same starts; the build fails only when the interval says so.
 *
 * Inputs, told apart by what is there:
 *   a Kepler result folder           run.json and kepler_episodes.json
 *   an Isaac Lab-Arena experiment    episode_results*.jsonl anywhere under it
 *   rows from any eval               kepler_rows.jsonl (task, episode, seed, success), or a folder holding it
 *   an Inspect Robots log            a .json file
 *
 * Two rules, named by the team:
 *   regression (default)   fail when the candidate is worse with 95% confidence
 *   non-inferior N         fail unless the candidate is shown to be no more than N points worse
 */

export type GateRule = { readonly kind: 'regression' } | { readonly kind: 'non-inferior'; readonly points: number };

export interface GateResult {
  /** 0 pass, 1 fail, 3 could not compare. */
  readonly exit: 0 | 1 | 3;
  readonly line: string;
  readonly markdown: string;
  readonly comparison: Comparison;
}

async function isFile(target: string): Promise<boolean> {
  return (await stat(target).catch(() => null))?.isFile() === true;
}

async function hasArenaResults(folder: string, depth = 0): Promise<boolean> {
  if (depth > 6) return false;
  for (const entry of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
    if (entry.isFile() && /^episode_results(?:_rebuild\d+)?(?:_rank\d+)?\.jsonl$/.test(entry.name)) return true;
    if (entry.isDirectory() && !entry.name.startsWith('.') && !(depth === 0 && entry.name === 'report') && (await hasArenaResults(path.join(folder, entry.name), depth + 1))) return true;
  }
  return false;
}

async function rowsFolder(file: string, into: string, name: string): Promise<string> {
  const rows = rowsFrom(await readFile(file, 'utf8'));
  const folder = path.join(into, name);
  await mkdir(path.join(folder, 'runs', 'a', 'round-0'), { recursive: true });
  const successes = rows.filter((row) => row.success).length;
  await writeFile(
    path.join(folder, 'run.json'),
    `${JSON.stringify({ run: name, status: 'done', config: { pin: 'command', seed: 0, episodesPerTask: rows.length, benchmark: { id: 'custom:ci' }, models: [{ label: 'a', id: name, revision: `rows:${path.basename(path.dirname(file))}`, name }] }, stop: null, source: { kind: 'rows', file } }, null, 2)}\n`,
  );
  await writeFile(path.join(folder, 'kepler_episodes.json'), `${JSON.stringify({ version: 1, run: name, rows }, null, 2)}\n`);
  await writeFile(path.join(folder, 'runs', 'a', 'round-0', 'eval_info.json'), `${JSON.stringify({ overall: { n_success: successes, n_episodes: rows.length }, source: 'rows' }, null, 2)}\n`);
  return folder;
}

/** Any accepted input as a Kepler result folder, imported into `into` when it is not one already. */
export async function resultFolder(target: string, into: string, name: string): Promise<string> {
  const info = await stat(target).catch(() => null);
  if (info === null) throw new Error(`${target} does not exist`);
  if (info.isDirectory()) {
    if ((await isFile(path.join(target, 'run.json'))) && (await isFile(path.join(target, 'kepler_episodes.json')))) return target;
    if (await isFile(path.join(target, 'kepler_rows.jsonl'))) return rowsFolder(path.join(target, 'kepler_rows.jsonl'), into, name);
    if (await hasArenaResults(target)) return (await writeArenaFolder(target, into, name, name)).folder;
    throw new Error(`${target} is not a result Kepler reads: no run.json, kepler_rows.jsonl or Isaac Lab-Arena episode_results*.jsonl`);
  }
  const base = path.basename(target);
  if (/^episode_results(?:_rebuild\d+)?(?:_rank\d+)?\.jsonl$/.test(base)) return (await writeArenaFolder(target, into, name, name)).folder;
  if (base.endsWith('.jsonl')) return rowsFolder(target, into, name);
  if (base.endsWith('.json')) return (await writeInspectFolder(target, into, name)).folder;
  throw new Error(`${target} is not a result Kepler reads`);
}

async function record(folder: string, id: string): Promise<ModelTestRecord> {
  const receipt = JSON.parse(await readFile(path.join(folder, 'run.json'), 'utf8')) as { config: { benchmark: { id: string }; seed: number; models: { id: string; revision: string }[] } };
  const model = receipt.config.models[0];
  return {
    id,
    request: { modelId: model?.id ?? id, revision: null, benchmark: receipt.config.benchmark.id as BenchmarkId, episodes: 0, seed: receipt.config.seed, runner: 'local' },
    compareWith: null,
    state: 'done',
    folder,
    startedAt: new Date(0).toISOString(),
    finishedAt: null,
    line: '',
    sentence: '',
    verified: false,
    kaggle: null,
    revisions: [model?.revision ?? 'unknown'],
  };
}

export async function gate(baseline: string, candidate: string, rule: GateRule = { kind: 'regression' }): Promise<GateResult> {
  if (rule.kind === 'non-inferior' && !(rule.points > 0 && rule.points <= 100)) throw new Error('--non-inferior takes points from 0 to 100, such as 5');
  const into = await mkdtemp(path.join(tmpdir(), 'kepler-gate-'));
  const baseFolder = await resultFolder(baseline, into, 'baseline');
  const candidateFolder = await resultFolder(candidate, into, 'candidate');
  const comparison = await compareModelTests({ folder: baseFolder }, { folder: candidateFolder });
  if (!comparison.ok) {
    return { exit: 3, line: `Kepler could not compare: ${comparison.sentence}`, markdown: `### Kepler could not compare these runs\n\n${comparison.sentence}\n`, comparison };
  }
  const delta = `${comparison.deltaPoints >= 0 ? '+' : '−'}${Math.abs(comparison.deltaPoints).toFixed(1)} pts (95% ${comparison.lowPoints.toFixed(1)} to ${comparison.highPoints.toFixed(1)}, ${String(comparison.pairs)} pairs)`;
  let exit: 0 | 1;
  let verdict: string;
  if (rule.kind === 'regression') {
    exit = comparison.highPoints < 0 ? 1 : 0;
    verdict = exit === 1 ? 'FAIL: the candidate is worse than the baseline' : comparison.lowPoints > 0 ? 'PASS: the candidate is better than the baseline' : 'PASS: no regression shown';
  } else {
    exit = comparison.lowPoints < -rule.points ? 1 : 0;
    verdict = exit === 1 ? `FAIL: not shown to be within ${String(rule.points)} points of the baseline` : `PASS: within ${String(rule.points)} points of the baseline, or better`;
  }
  const report = await reportMarkdown(await record(candidateFolder, 'candidate'), await record(baseFolder, 'baseline'));
  const rules = rule.kind === 'regression' ? 'fails when the candidate is worse with 95% confidence' : `fails unless the candidate is shown to be no more than ${String(rule.points)} points worse`;
  return {
    exit,
    line: `${verdict} · ${delta}`,
    markdown: `**Kepler gate: ${verdict}** (${rules})\n\n${report}`,
    comparison,
  };
}
