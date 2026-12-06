/**
 * A standalone result report: one HTML file with no network in it.
 *
 * The Markdown report is for a pull request or a chat thread, where a renderer already exists. This
 * report is for the places where one does not: an attachment, a USB stick, a lab wiki that strips
 * scripts, a reviewer's browser with no connection. So the whole document is text, inline CSS and
 * inline SVG. There is no script, no font URL, no image host and no analytics; opening it cannot
 * make a request.
 *
 * Every value that came from a model id, a folder, a failure label or a revision is escaped on the
 * way in. A model id is untrusted input in the same sense a dataset name is: it may contain a `<`,
 * and a report that executes it is a report that cannot be sent to a reviewer.
 *
 * The input is a plain shape rather than a `ModelTestRecord`, so the renderer can be used from the
 * main process, a test, or a future export without importing Electron or a database.
 */

export interface ReportTask {
  readonly task: string;
  readonly successes: number;
  readonly episodes: number;
}

export interface ReportFailure {
  readonly mode: string;
  readonly count: number;
  /** Optional operator note, escaped like every other string. */
  readonly note?: string;
}

export interface ReportScore {
  readonly successes: number;
  readonly episodes: number;
  /** A fraction in [0, 1]. Values outside the range are printed as reported, never guessed around. */
  readonly rate: number;
  readonly low: number;
  readonly high: number;
  /** Wilson or cluster-robust Wilson, as the producer named it. */
  readonly method?: string;
  readonly perTask?: readonly ReportTask[];
}

export interface ReportComparison extends ReportScore {
  readonly modelId: string;
  /** The arm the difference is measured against, so a reader can see both rates. */
  readonly baseline?: {
    readonly modelId: string;
    readonly rate: number;
    readonly successes: number;
    readonly episodes: number;
  };
  /** The number of episodes both arms ran on the same starts; not the candidate's episode count. */
  readonly pairedEpisodes?: number;
  /** Candidate minus baseline, in percentage points. */
  readonly deltaPoints: number;
  readonly lowPoints: number;
  readonly highPoints: number;
  /** McNemar's exact p, or 1 when the producer did not compute one. */
  readonly p: number;
  readonly pairs: number;
  readonly bOnly?: number;
  readonly aOnly?: number;
  readonly ties?: number;
}

export interface ReportDatasetHash {
  readonly label: string;
  readonly sha256: string;
  readonly bytes?: number;
}

export interface ReportHtmlInput {
  readonly modelId: string;
  readonly testId: string;
  readonly benchmark: string;
  readonly state?: string;
  readonly verified?: boolean;
  readonly folder?: string | null;
  readonly finishedAt?: string | null;
  /** Hub commits or a local checkpoint pin, in the order the run used them. */
  readonly revisions?: readonly string[];
  readonly datasets?: readonly ReportDatasetHash[];
  /** The Kepler commit that produced the result, when the caller knows it. */
  readonly commit?: string | null;
  readonly runner?: string | null;
  readonly score: ReportScore;
  readonly failures?: readonly ReportFailure[];
  readonly comparison?: ReportComparison | null;
  /** Free-form provenance sentences, escaped and printed after the tables. */
  readonly notes?: readonly string[];
}

/** HTML text and attribute escaping. One function, used for every interpolated value. */
export function escapeHtml(value: unknown): string {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function count(value: unknown): string {
  return finite(value) ? String(Math.max(0, Math.trunc(value))) : '—';
}

function percent(fraction: unknown): string {
  return finite(fraction) ? `${(fraction * 100).toFixed(0)}%` : '—';
}

function interval(score: ReportScore): string {
  return `${percent(score.low)}–${percent(score.high)}`;
}

function points(value: unknown): string {
  if (!finite(value)) return '—';
  const rounded = value.toFixed(0);
  return value > 0 ? `+${rounded}` : rounded;
}

function pValue(value: unknown): string {
  if (!finite(value)) return '—';
  return value < 0.001 ? '< 0.001' : value.toFixed(3);
}

function rateOf(score: ReportScore): number {
  if (finite(score.rate)) return Math.max(0, Math.min(1, score.rate));
  if (finite(score.episodes) && score.episodes > 0 && finite(score.successes)) {
    return Math.max(0, Math.min(1, score.successes / score.episodes));
  }
  return 0;
}

/** The success bar as inline SVG: a filled width and a visible remainder, no library. */
function successBar(score: ReportScore): string {
  const rate = rateOf(score);
  const width = Math.round(rate * 1000) / 10;
  const label = `${percent(rate)} of ${count(score.episodes)} episodes succeeded`;
  return [
    `<svg class="bar" viewBox="0 0 100 8" role="img" aria-label="${escapeHtml(label)}" preserveAspectRatio="none">`,
    '<rect x="0" y="0" width="100" height="8" rx="2" class="bar-track"/>',
    `<rect x="0" y="0" width="${width.toFixed(1)}" height="8" rx="2" class="bar-fill"/>`,
    '</svg>',
  ].join('');
}

function taskTable(score: ReportScore): string {
  const tasks = score.perTask ?? [];
  if (tasks.length === 0) return '<p class="muted">No per-task rows were supplied.</p>';
  const rows = tasks
    .map(
      (task) =>
        `<tr><td>${escapeHtml(task.task)}</td><td class="num">${count(task.successes)}</td><td class="num">${count(task.episodes)}</td><td class="num">${percent(finite(task.episodes) && task.episodes > 0 ? task.successes / task.episodes : 0)}</td></tr>`,
    )
    .join('');
  return `<table><thead><tr><th>Task</th><th class="num">Solved</th><th class="num">Episodes</th><th class="num">Rate</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function failureTable(failures: readonly ReportFailure[]): string {
  if (failures.length === 0) return '<p class="muted">No failure modes were recorded.</p>';
  const rows = failures
    .map(
      (failure) =>
        `<tr><td>${escapeHtml(failure.mode)}</td><td class="num">${count(failure.count)}</td><td>${failure.note === undefined ? '' : escapeHtml(failure.note)}</td></tr>`,
    )
    .join('');
  return `<table><thead><tr><th>Failure</th><th class="num">Trials</th><th>Note</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function provenance(input: ReportHtmlInput): string {
  const rows: [string, string][] = [
    ['Test', input.testId],
    ['Model', input.modelId],
    ['Benchmark', input.benchmark],
    ['State', input.state ?? 'done'],
    ['Verified', input.verified === true ? 'Yes' : 'No — Kepler has not matched this pairing to a published number'],
  ];
  if (input.commit !== undefined && input.commit !== null) rows.push(['Kepler commit', input.commit]);
  if (input.runner !== undefined && input.runner !== null) rows.push(['Ran on', input.runner]);
  if (input.folder !== undefined && input.folder !== null) rows.push(['Result folder', input.folder]);
  if (input.finishedAt !== undefined && input.finishedAt !== null) rows.push(['Finished', input.finishedAt]);
  rows.push(['Scoring method', input.score.method ?? 'not recorded']);
  for (const [index, revision] of (input.revisions ?? []).entries()) rows.push([`Pinned revision ${String(index + 1)}`, revision]);
  for (const dataset of input.datasets ?? []) {
    rows.push([
      `Dataset ${dataset.label}`,
      dataset.bytes === undefined ? dataset.sha256 : `${dataset.sha256} (${count(dataset.bytes)} bytes)`,
    ]);
  }
  for (const [index, note] of (input.notes ?? []).entries()) rows.push([`Note ${String(index + 1)}`, note]);
  const body = rows.map(([label, value]) => `<tr><th>${escapeHtml(label)}</th><td><code>${escapeHtml(value)}</code></td></tr>`).join('');
  return `<table class="provenance"><tbody>${body}</tbody></table>`;
}

function comparisonSection(comparison: ReportComparison | null | undefined): string {
  if (comparison === undefined || comparison === null) return '';
  const paired =
    comparison.aOnly === undefined && comparison.bOnly === undefined && comparison.ties === undefined
      ? ''
      : `<p class="muted">On the same starts: ${count(comparison.bOnly)} only the candidate solved, ${count(comparison.aOnly)} only the baseline, ${count(comparison.ties)} the same for both.</p>`;
  return [
    '<section class="card">',
    '<h2>Comparison</h2>',
    `<p class="lede"><strong>${escapeHtml(comparison.modelId)}</strong> scored ${percent(comparison.rate)} (${interval(comparison)}), ${count(comparison.successes)} of ${count(comparison.episodes)} episodes${comparison.baseline === undefined ? '' : `; <strong>${escapeHtml(comparison.baseline.modelId)}</strong> scored ${percent(comparison.baseline.rate)} (${count(comparison.baseline.successes)} of ${count(comparison.baseline.episodes)})`}.</p>`,
    `<p class="delta">Difference: <strong>${points(comparison.deltaPoints)} points</strong> (95% paired interval ${points(comparison.lowPoints)} to ${points(comparison.highPoints)}, p ${escapeHtml(pValue(comparison.p))}) over ${count(comparison.pairedEpisodes ?? comparison.pairs)} paired episodes.</p>`,
    paired,
    '</section>',
  ].join('');
}

function documentTitle(input: ReportHtmlInput): string {
  return `${input.modelId} on ${input.benchmark}`;
}

/**
 * Render the report. Pure: the same input produces the same bytes, with no timestamp of its own.
 */
export function reportHtml(input: ReportHtmlInput): string {
  const title = documentTitle(input);
  const verified = input.verified === true;
  const failures = input.failures ?? [];
  const datasets = input.datasets ?? [];
  const revisions = input.revisions ?? [];
  const notes = input.notes ?? [];
  const comparison = input.comparison ?? null;
  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(title)}</title>`,
    '<style>',
    ':root{color-scheme:light dark;--ink:#18181b;--mute:#52525b;--line:#d4d4d8;--page:#fafafa;--card:#fff;--accent:#2563eb;--track:#e4e4e7;--ok:#15803d}',
    '*{box-sizing:border-box}body{margin:0;padding:48px 24px;background:var(--page);color:var(--ink);font:15px/1.55 ui-sans-serif,system-ui,-apple-system,Segoe UI,sans-serif}',
    'main{max-width:880px;margin:0 auto}.eyebrow{font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:var(--mute);margin:0 0 8px}',
    'h1{font-size:32px;line-height:1.15;margin:0 0 8px;letter-spacing:-.02em}h2{font-size:18px;margin:0 0 12px}',
    '.lede{color:var(--mute);margin:0 0 24px}.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:24px;margin:20px 0}',
    '.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin:20px 0}',
    '.kpi{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:16px}.kpi b{display:block;font-size:26px;line-height:1.1}',
    '.kpi span{font-size:12px;color:var(--mute)}.bar{width:100%;height:8px;display:block;margin:18px 0 4px}.bar-track{fill:var(--track)}.bar-fill{fill:var(--ok)}',
    'table{width:100%;border-collapse:collapse;font-size:14px}th,td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--line);vertical-align:top}',
    'thead th{font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:var(--mute)}.num{text-align:right;font-variant-numeric:tabular-nums}',
    '.provenance th{width:36%;font-weight:500;color:var(--mute)}code{font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;overflow-wrap:anywhere}',
    '.tag{display:inline-block;border:1px solid var(--line);border-radius:999px;padding:2px 9px;font-size:12px;color:var(--mute)}',
    '.delta{font-size:15px}.muted{color:var(--mute)}footer{margin-top:28px;font-size:12px;color:var(--mute)}',
    '@media print{body{padding:0;background:#fff}.card{break-inside:avoid}}',
    '</style>',
    '</head>',
    '<body>',
    '<main data-kepler-report="1">',
    '<p class="eyebrow">Kepler result report</p>',
    `<h1>${escapeHtml(title)}</h1>`,
    `<p class="lede">Test <code>${escapeHtml(input.testId)}</code> · <span class="tag">${verified ? 'Verified setup' : 'Unverified setup'}</span></p>`,
    '<section class="kpis">',
    `<div class="kpi"><b>${percent(input.score.rate)}</b><span>Success rate (${count(input.score.successes)} of ${count(input.score.episodes)})</span></div>`,
    `<div class="kpi"><b>${escapeHtml(interval(input.score))}</b><span>95% interval</span></div>`,
    `<div class="kpi"><b>${count(input.score.episodes)}</b><span>Episodes</span></div>`,
    `<div class="kpi"><b>${escapeHtml(input.state ?? 'done')}</b><span>State</span></div>`,
    '</section>',
    successBar(input.score),
    '<p class="muted">The bar is the reported success rate; the interval is above, not inside the bar.</p>',
    '<section class="card"><h2>By task</h2>',
    taskTable(input.score),
    '</section>',
    '<section class="card"><h2>Failures</h2>',
    failureTable(failures),
    '</section>',
    comparisonSection(comparison),
    '<section class="card"><h2>Provenance</h2>',
    provenance(input),
    '</section>',
    revisions.length === 0 ? '' : '<p class="muted">Every revision above is the one the result was pinned to; a different commit is a different result.</p>',
    datasets.length === 0 ? '' : '<p class="muted">Dataset hashes are SHA-256, printed exactly as supplied.</p>',
    notes.length === 0 ? '' : `<p class="muted">${String(notes.length)} provenance note${notes.length === 1 ? '' : 's'} are listed above.</p>`,
    '<footer>Made with Kepler. This report is self-contained: no script, font, image or analytics is fetched when it opens.</footer>',
    '</main>',
    '</body>',
    '</html>',
    '',
  ].join('\n');
}
