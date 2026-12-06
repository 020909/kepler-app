import { failureCounts } from './failures.ts';
import { failureLine, type FailureCount } from '../../shared/failures.ts';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { benchmarkById, ranWhere } from '../../shared/model-test.ts';
import type { ModelTestRecord } from './kaggle-eval.ts';
import { compareModelTests, scoreRun, type Comparison, type Score } from './score.ts';
import { reportHtml, type ReportComparison, type ReportScore } from '../report/html.ts';

/**
 * K31: a result as Markdown, for the places a team decides: a pull request, a Slack thread, a
 * design review. It says the verdict first, then the numbers behind it, the method in one line, and
 * how to check it: the folder, the pinned revisions, the signed bundle when there is one. GitHub,
 * Slack and Notion all render it as written.
 */

const pct = (value: number): string => `${(value * 100).toFixed(0)}%`;
const range = (score: Score): string => `${pct(score.low)}–${pct(score.high)}`;

function methodLine(score: Score): string {
  if (/cluster/i.test(score.method)) {
    return `95% intervals are cluster-robust Wilson, clustered by task (${String(score.perTask.length)} tasks), so episodes of one task are not counted as independent.`;
  }
  return score.perTask.length > 1
    ? `95% intervals are Wilson score intervals; ${String(score.perTask.length)} tasks are too few to cluster by task, so read them as somewhat narrow.`
    : '95% intervals are Wilson score intervals.';
}

/** Per-task rows: one model's counts, or both side by side in a comparison. */
function taskTable(first: Score, second: Score | null): string[] {
  if (first.perTask.length < 2) return [];
  const label = (name: string): string => name.replace(/ 0$/, '');
  if (second === null) {
    return ['', '| Task | Solved |', '|---|---|', ...first.perTask.map((task) => `| ${label(task.task)} | ${String(task.successes)} of ${String(task.episodes)} |`)];
  }
  const theirs = new Map(second.perTask.map((task) => [task.task, task]));
  return [
    '',
    `| Task | ${first.modelId} | ${second.modelId} |`,
    '|---|---|---|',
    ...first.perTask.map((task) => {
      const other = theirs.get(task.task);
      return `| ${label(task.task)} | ${String(task.successes)} of ${String(task.episodes)} | ${other === undefined ? '—' : `${String(other.successes)} of ${String(other.episodes)}`} |`;
    }),
  ];
}

/** The bundle signing writes at `<folder>/bundle/<label>`, when this result was signed. */
async function signedBundle(folder: string): Promise<string | null> {
  for (const label of ['a', 'b']) {
    const directory = path.join(folder, 'bundle', label);
    if (await stat(directory).then((info) => info.isDirectory()).catch(() => false)) return directory;
  }
  return null;
}

/**
 * Everything both renderers print, read once.
 *
 * The Markdown and HTML documents are two views of one result, so they collect through this one
 * function: a folder that changes between two separate reads could otherwise give the two reports
 * different scores, and the expensive scoring would run twice for one answer.
 */
interface CollectedReport {
  readonly comparison: Comparison | null;
  readonly score: Score;
  readonly failures: readonly FailureCount[] | null;
  readonly theirFailures: readonly FailureCount[] | null;
  readonly bundle: string | null;
}

async function collectReport(run: ModelTestRecord, against?: ModelTestRecord | null): Promise<CollectedReport> {
  if (run.state !== 'done' || run.folder === null) throw new Error('Only a finished test has a report');
  let comparison: Comparison | null = null;
  if (against !== undefined && against !== null) {
    if (against.state !== 'done' || against.folder === null) throw new Error('The other test has not finished');
    comparison = await compareModelTests({ folder: against.folder }, { folder: run.folder });
  } else if (run.compareWith !== null) {
    comparison = await compareModelTests({ folder: run.folder, label: 'a' }, { folder: run.folder, label: 'b' });
  }
  const score = comparison !== null && comparison.ok ? comparison.second : await scoreRun(run.folder);
  const failures = await failureCounts(run.folder);
  const theirFailures = against !== undefined && against !== null && against.folder !== null ? await failureCounts(against.folder) : null;
  const bundle = await signedBundle(run.folder);
  return { comparison, score, failures, theirFailures, bundle };
}

/** The same result as one self-contained HTML file, beside the Markdown a chat thread gets. */
export async function reportStandaloneHtml(run: ModelTestRecord, against?: ModelTestRecord | null): Promise<string> {
  if (run.folder === null) throw new Error('Only a finished test has a report');
  const { comparison, score, failures } = await collectReport(run, against);
  const asReportScore = (one: Score): ReportScore => ({
    successes: one.successes,
    episodes: one.episodes,
    rate: one.rate,
    low: one.low,
    high: one.high,
    method: one.method,
    perTask: one.perTask.map((task) => ({ task: task.task, successes: task.successes, episodes: task.episodes })),
  });
  const compared: ReportComparison | null =
    comparison !== null && comparison.ok
      ? {
          ...asReportScore(comparison.second),
          modelId: comparison.second.modelId,
          baseline: {
            modelId: comparison.first.modelId,
            rate: comparison.first.rate,
            successes: comparison.first.successes,
            episodes: comparison.first.episodes,
          },
          pairedEpisodes: comparison.pairs,
          /* The HTML report prints the candidate's score beside its baseline; both arms are kept below. */
          deltaPoints: comparison.deltaPoints,
          lowPoints: comparison.lowPoints,
          highPoints: comparison.highPoints,
          p: comparison.p,
          pairs: comparison.pairs,
          bOnly: comparison.bOnly,
          aOnly: comparison.aOnly,
          ties: comparison.ties,
        }
      : null;
  return reportHtml({
    modelId: run.request.modelId,
    testId: run.id,
    benchmark: benchmarkById(run.request.benchmark)?.title ?? run.request.benchmark,
    state: run.state,
    verified: run.verified,
    folder: run.folder,
    finishedAt: run.finishedAt ?? run.startedAt,
    revisions: run.revisions,
    runner: ranWhere(run),
    score: asReportScore(score),
    ...(failures === null ? {} : { failures: failures.map((one) => ({ mode: one.mode, count: one.count })) }),
    comparison: compared,
    notes: [
      comparison !== null && comparison.ok
        ? `Compared with ${comparison.first.modelId}; the interval and p describe the difference in percentage points on ${String(comparison.pairs)} paired episodes.`
        : 'No paired comparison was recorded for this run.',
      comparison !== null && !comparison.ok ? `Not compared: ${comparison.sentence}` : '',
    ].filter((line) => line !== ''),
  });
}

export async function reportMarkdown(run: ModelTestRecord, against?: ModelTestRecord | null): Promise<string> {
  if (run.folder === null) throw new Error('Only a finished test has a report');
  const benchmark = benchmarkById(run.request.benchmark)?.title ?? run.request.benchmark;
  const place = ranWhere(run);
  const where = place === 'Kaggle T4' ? 'Run on a Kaggle T4.' : place === 'Real robot' ? 'Scored by an operator on the real robot.' : place === 'Imported' ? 'Imported from its own eval and scored by Kepler.' : `Run on ${place}.`;
  const setup = run.verified ? 'Verified setup' : 'Unverified setup (Kepler has not matched this pairing to a published number)';
  const { comparison, score, failures: mine, theirFailures: theirs, bundle } = await collectReport(run, against);
  const lines: string[] = [];
  if (comparison !== null && comparison.ok) {
    const { first, second } = comparison;
    lines.push(`### ${comparison.line}`, '');
    lines.push(`**${benchmark}** · ${String(comparison.pairs)} paired episodes · ${setup}`, '');
    lines.push('| Model | Success | 95% interval | Episodes |', '|---|---|---|---|');
    for (const arm of [first, second]) lines.push(`| ${arm.modelId} | **${pct(arm.rate)}** | ${range(arm)} | ${String(arm.successes)} of ${String(arm.episodes)} |`);
    lines.push(
      '',
      `Difference: **${comparison.deltaPoints >= 0 ? '+' : '−'}${Math.abs(comparison.deltaPoints).toFixed(0)} points** (95% paired interval ${comparison.lowPoints.toFixed(0)} to ${comparison.highPoints.toFixed(0)}, p ${comparison.p < 0.001 ? '< 0.001' : comparison.p.toFixed(3)}). ` +
        `On the same starts, ${String(comparison.bOnly)} episodes only ${second.modelId} solved, ${String(comparison.aOnly)} only ${first.modelId}, ${String(comparison.ties)} the same for both.`,
    );
    if (comparison.stoppedEarly !== null) lines.push('', `Stopped early at ${String(comparison.stoppedEarly.episodesPerTask)} of ${String(comparison.stoppedEarly.budget)} episodes per task: the answer was already decided.`);
    lines.push(...taskTable(first, second));
    lines.push('', `<sub>${methodLine(first)} The difference uses Tango's interval for paired proportions. ${where}</sub>`);
  } else {
    lines.push(`### ${score.modelId}: ${pct(score.rate)} on ${benchmark}`, '');
    lines.push(`**${pct(score.rate)}** success (95% interval ${range(score)}), ${String(score.successes)} of ${String(score.episodes)} episodes · ${setup}`);
    lines.push(...taskTable(score, null));
    if (comparison !== null && !comparison.ok) lines.push('', `Not compared: ${comparison.sentence}`);
    lines.push('', `<sub>${methodLine(score)} ${where}</sub>`);
  }
  /** Why trials failed, when an operator recorded it: one line per run, the earlier one first. */
  if (theirs !== null && mine !== null) {
    const modes = [...new Set([...theirs, ...mine].map((one) => one.mode))];
    const count = (list: readonly FailureCount[], mode: string): number => list.find((one) => one.mode === mode)?.count ?? 0;
    lines.push('', `| Failure | ${against!.request.modelId} | ${run.request.modelId} |`, '|---|---|---|', ...modes.map((mode) => `| ${mode} | ${String(count(theirs, mode))} | ${String(count(mine, mode))} |`));
  } else if (mine !== null && mine.length > 0) {
    lines.push('', `Failures, as the operator recorded them: ${failureLine(mine)}.`);
  }
  lines.push(
    '',
    '<details><summary>How to check this</summary>',
    '',
    `- Result folder: \`${run.folder}\``,
    `- Pinned: ${run.revisions.map((revision) => `\`${revision.length > 24 ? revision.slice(0, 24) : revision}\``).join(', ')}`,
    bundle === null ? '- Not signed' : `- Signed: \`node bin/kepler-verify.mjs ${bundle}\``,
    `- Test ${run.id}, finished ${run.finishedAt ?? run.startedAt}`,
    '',
    '</details>',
    '',
    '<sub>Made with Kepler</sub>',
  );
  return `${lines.join('\n')}\n`;
}
