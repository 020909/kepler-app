/**
 * The adoption scan, as the main process reads it: what this machine already has.
 *
 * Every source here is bounded and every bound is reported. A home directory can hold
 * anything, and the first launch is the worst possible moment to stall, so each read takes
 * a fixed amount and turns what it left out into a sentence the surface prints beside the
 * finding. What the scan never does: a network call, an account, a key, a write. It reads
 * the engineer's own machine and returns a report for them to look at and correct.
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import {
  ADOPTION_VERSION,
  type AdoptionReport,
  type AdoptionRow,
  type AdoptionSourceId,
  type SourceProgress,
} from '../../shared/adoption.ts';

export interface AdoptionRequest {
  readonly home: string;
  /** Where the engineer's repository is, when the app knows one. */
  readonly repository?: string | null;
  /** Shell history lines to read. The rest is counted and skipped. */
  readonly historyLines?: number;
  /** Directory entries any one walk may list before it stops and says so. */
  readonly maxEntries?: number;
  readonly maxDepth?: number;
  readonly now?: string;
}

const DEFAULT_HISTORY_LINES = 5000;
const DEFAULT_MAX_ENTRIES = 2000;
const DEFAULT_MAX_DEPTH = 4;
const HISTORY_READ_BYTES = 4 * 1024 * 1024;

const LAUNCHERS: readonly { readonly pattern: RegExp; readonly name: string; readonly inference: string }[] = [
  {
    pattern: /(?:^|[\s;&|])lerobot-train\b/,
    name: 'lerobot-train',
    inference: 'your fits, as commands Kepler can read and start again',
  },
  {
    pattern: /(?:^|[\s;&|])lerobot-record\b/,
    name: 'lerobot-record',
    inference: 'your takes, as the corpus they were recorded into',
  },
  {
    pattern: /(?:^|[\s;&|])lerobot-eval\b/,
    name: 'lerobot-eval',
    inference: 'your evaluations, as the numbers this record is about',
  },
  {
    pattern: /(?:^|[\s;&|])python[0-9.]*\s+\S*train\.py\b/,
    name: 'python train.py',
    inference: 'fits launched outside LeRobot, which Kepler will read but cannot start',
  },
  {
    pattern: /(?:^|[\s;&|])accelerate\s+launch\b/,
    name: 'accelerate launch',
    inference: 'multi device fits, as attempts with their launch line recorded',
  },
  {
    pattern: /(?:^|[\s;&|])ros2\b/,
    name: 'ros2',
    inference: 'the rig side of your work, which Kepler reports but never drives',
  },
];

const progressOf = (id: AdoptionSourceId, label: string): SourceProgress => ({
  id,
  label,
  detail: null,
  state: 'pending',
  skipped: null,
});

async function exists(target: string): Promise<boolean> {
  try {
    await stat(target);
    return true;
  } catch {
    return false;
  }
}

/** The history file this machine has, in the order a shell would read it. */
async function historyFile(home: string): Promise<string | null> {
  for (const name of ['.zsh_history', '.bash_history', '.local/share/fish/fish_history']) {
    const candidate = path.join(home, name);
    if (await exists(candidate)) return candidate;
  }
  return null;
}

/** A history line without a shell's own decoration, so the grammar sees the command. */
function commandOf(line: string): string {
  const zsh = /^: \d+:\d+;(.*)$/.exec(line);
  return zsh?.[1] ?? line;
}

export interface HistoryReading {
  readonly rows: readonly AdoptionRow[];
  readonly lines: number;
  readonly skipped: string | null;
}

/** Reads the tail of a shell history and counts what a launch grammar recognises. */
export async function readHistory(home: string, limit = DEFAULT_HISTORY_LINES): Promise<HistoryReading> {
  const file = await historyFile(home);
  if (file === null) {
    return { rows: [], lines: 0, skipped: null };
  }
  let text: string;
  try {
    const buffer = await readFile(file);
    const tail = buffer.subarray(Math.max(0, buffer.length - HISTORY_READ_BYTES));
    text = tail.toString('utf8');
  } catch (error) {
    return { rows: [], lines: 0, skipped: `could not read ${path.basename(file)}: ${(error as Error).message}` };
  }

  const all = text.split('\n').filter((line) => line.trim().length > 0);
  // The last line may be a partial command if the read started mid file; it is dropped
  // rather than counted, because a half a command is not an invocation.
  const usable = text.length === HISTORY_READ_BYTES ? all.slice(1, all.length - 1) : all;
  const counts = new Map<string, number>();
  for (const raw of usable) {
    const command = commandOf(raw);
    for (const launcher of LAUNCHERS) {
      if (launcher.pattern.test(command)) {
        counts.set(launcher.name, (counts.get(launcher.name) ?? 0) + 1);
      }
    }
  }

  const rows = [...counts.entries()].map(([name, count]) => {
    const launcher = LAUNCHERS.find((entry) => entry.name === name)!;
    return {
      id: `shell-history/${name}`,
      source: 'shell-history' as const,
      label: `${formatCount(count)} ${count === 1 ? 'invocation' : 'invocations'} of ${name}`,
      detail: path.basename(file),
      inference: launcher.inference,
    };
  });

  const skipped =
    usable.length > limit
      ? `read the last ${formatCount(limit)} of ${formatCount(usable.length)} lines in ${path.basename(file)}`
      : text.length === HISTORY_READ_BYTES
        ? `read the last ${Math.round(HISTORY_READ_BYTES / 1024 / 1024)} MB of ${path.basename(file)}`
        : null;

  return { rows: skipped === null ? rows : rows.slice(0, rows.length), lines: Math.min(usable.length, limit), skipped };
}

/** Walks to a bounded depth looking for `outputs/` folders that carry a `train_config.json`. */
export async function readOutputs(
  roots: readonly string[],
  maxEntries = DEFAULT_MAX_ENTRIES,
  maxDepth = DEFAULT_MAX_DEPTH,
): Promise<{ readonly attempts: number; readonly folders: readonly string[]; readonly skipped: string | null }> {
  let visited = 0;
  let truncated = false;
  const found: string[] = [];

  /** Every `train_config.json` inside an outputs folder, to a bounded depth. */
  const collectConfigs = async (directory: string, depth: number): Promise<void> => {
    if (truncated || depth > 4) return;
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (truncated) return;
      if (entry.name.startsWith('.')) continue;
      const child = path.join(directory, entry.name);
      if (entry.isFile() && entry.name === 'train_config.json') {
        found.push(path.dirname(child));
        continue;
      }
      if (!entry.isDirectory()) continue;
      visited += 1;
      if (visited > maxEntries) {
        truncated = true;
        return;
      }
      await collectConfigs(child, depth + 1);
    }
  };

  const walk = async (directory: string, depth: number): Promise<void> => {
    if (truncated || depth > maxDepth) return;
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      visited += 1;
      if (visited > maxEntries) {
        truncated = true;
        return;
      }
      const child = path.join(directory, entry.name);
      if (entry.name === 'outputs') {
        // LeRobot writes `outputs/train/<run>/checkpoints/<step>/pretrained_model/train_config.json`,
        // so an attempt is a config found anywhere inside an outputs folder, not a folder
        // directly under it. The inner walk is bounded by the same budget as the outer one.
        await collectConfigs(child, 0);
        continue;
      }
      await walk(child, depth + 1);
    }
  };

  for (const root of roots) {
    if (await exists(root)) await walk(root, 0);
  }

  return {
    attempts: found.length,
    folders: found,
    skipped: truncated ? `stopped after ${formatCount(maxEntries)} folders; deeper folders were not read` : null,
  };
}

/** The model cache, counted rather than opened. */
export async function readCache(
  home: string,
  maxEntries = DEFAULT_MAX_ENTRIES,
): Promise<{ readonly models: number; readonly datasets: number; readonly skipped: string | null }> {
  const hub = path.join(home, '.cache', 'huggingface', 'hub');
  if (!(await exists(hub))) {
    return { models: 0, datasets: 0, skipped: null };
  }
  try {
    const entries = await readdir(hub, { withFileTypes: true });
    const models = entries.filter((entry) => entry.isDirectory() && entry.name.startsWith('models--')).length;
    const datasets = entries.filter((entry) => entry.isDirectory() && entry.name.startsWith('datasets--')).length;
    return {
      models,
      datasets,
      skipped: entries.length > maxEntries ? `listed ${formatCount(maxEntries)} cache entries of ${formatCount(entries.length)}` : null,
    };
  } catch (error) {
    return { models: 0, datasets: 0, skipped: `could not list the model cache: ${(error as Error).message}` };
  }
}

/**
 * The LeRobot datasets on this machine, as folders this product can open.
 *
 * The cache is where a downloaded dataset lives and the work folder is where one gets copied, so
 * the scan looks for `meta/info.json` — the one file that makes a folder a dataset — inside both,
 * to a bounded depth and with a bounded number of directories visited. The first three are listed
 * and the rest are counted, because a first launch needs one place to start and not an inventory.
 */
export async function readDatasets(
  roots: readonly string[],
  maxEntries = DEFAULT_MAX_ENTRIES,
  maxDepth = DEFAULT_MAX_DEPTH,
): Promise<{
  readonly datasets: readonly { readonly root: string; readonly name: string; readonly episodes: number; readonly tasks: number }[];
  readonly total: number;
  readonly skipped: string | null;
}> {
  let visited = 0;
  let truncated = false;
  const found: { root: string; name: string; episodes: number; tasks: number }[] = [];

  const walk = async (directory: string, depth: number): Promise<void> => {
    if (truncated || depth > maxDepth) return;
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (truncated) return;
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const child = path.join(directory, entry.name);
      if (entry.name === 'meta' && (await exists(path.join(child, 'info.json')))) {
        const parent = path.dirname(child);
        const info = await readFile(path.join(child, 'info.json'), 'utf8')
          .then((text) => JSON.parse(text) as { total_episodes?: number; total_tasks?: number })
          .catch(() => null);
        if (info !== null && typeof info.total_episodes === 'number') {
          found.push({
            root: parent,
            name: path.basename(parent),
            episodes: info.total_episodes,
            tasks: typeof info.total_tasks === 'number' ? info.total_tasks : 0,
          });
        }
        continue;
      }
      visited += 1;
      if (visited > maxEntries) {
        truncated = true;
        return;
      }
      await walk(child, depth + 1);
    }
  };

  for (const root of roots) await walk(root, 0);

  const unique = [...new Map(found.map((one) => [one.root, one])).values()];
  return {
    datasets: unique.slice(0, 3),
    total: unique.length,
    skipped: truncated
      ? `stopped after ${formatCount(maxEntries)} folders, so there may be datasets this scan did not reach`
      : unique.length > 3
        ? `listed 3 of ${formatCount(unique.length)} datasets found`
        : null,
  };
}

export function formatCount(value: number): string {
  return new Intl.NumberFormat('en-US').format(value);
}

/**
 * The scan. One report, every source bounded, and every bound printed.
 */
export async function scanAdoption(
  request: AdoptionRequest,
  notify?: (progress: readonly SourceProgress[], historyLines: number) => void,
): Promise<AdoptionReport> {
  const home = request.home;
  const limit = request.historyLines ?? DEFAULT_HISTORY_LINES;
  const maxEntries = request.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const maxDepth = request.maxDepth ?? DEFAULT_MAX_DEPTH;

  const progress: SourceProgress[] = [
    progressOf('repository', 'reading the repository'),
    progressOf('shell-history', 'reading shell history'),
    progressOf('model-cache', 'reading the model cache'),
    progressOf('outputs', 'reading outputs'),
    progressOf('datasets', 'looking for datasets'),
    progressOf('keybindings', 'reading your keys'),
  ];
  const settle = (id: AdoptionSourceId, detail: string | null, skipped: string | null): void => {
    const at = progress.findIndex((entry) => entry.id === id);
    const current = progress[at];
    if (current !== undefined) {
      progress[at] = { ...current, detail, state: skipped === null ? 'done' : 'skipped', skipped };
      say();
    }
  };
  const say = (): void => notify?.(progress.map((entry) => ({ ...entry })), 0);
  const markReading = (id: AdoptionSourceId): void => {
    const at = progress.findIndex((entry) => entry.id === id);
    if (at >= 0) {
      progress[at] = { ...progress[at]!, state: 'reading' };
    }
    say();
  };

  const rows: AdoptionRow[] = [];
  const skipped: string[] = [];

  // The shell history, first, because it is the source that carries the most and the
  // number the progress line shows while it runs.
  markReading('shell-history');
  say();
  const history = await readHistory(home, limit);
  settle('shell-history', `${formatCount(history.lines)} lines`, history.skipped);
  if (history.skipped !== null) skipped.push(history.skipped);
  rows.push(...history.rows);

  // The model cache.
  markReading('model-cache');
  const cache = await readCache(home, maxEntries);
  settle(
    'model-cache',
    cache.models + cache.datasets === 0 ? 'nothing cached' : `${formatCount(cache.models)} models`,
    cache.skipped,
  );
  if (cache.skipped !== null) skipped.push(cache.skipped);
  if (cache.datasets > 0) {
    rows.push({
      id: 'model-cache/datasets',
      source: 'model-cache',
      label: `${formatCount(cache.datasets)} datasets in the Hugging Face cache`,
      detail: path.join('~', '.cache', 'huggingface', 'hub'),
      inference: 'the datasets your fits name, resolved from the cache instead of downloaded twice',
    });
  }
  if (cache.models > 0) {
    rows.push({
      id: 'model-cache/models',
      source: 'model-cache',
      label: `${formatCount(cache.models)} models in the Hugging Face cache`,
      detail: path.join('~', '.cache', 'huggingface', 'hub'),
      inference: 'the weights behind your checkpoints, read from disk and never uploaded',
    });
  }

  // The outputs folders, which are the only place a past attempt can be reconstructed.
  markReading('outputs');
  const roots = [request.repository ?? null, home].filter((root): root is string => root !== null);
  const outputs = await readOutputs(roots, maxEntries, maxDepth);
  settle('outputs', outputs.attempts === 0 ? 'no train_config.json found' : `${formatCount(outputs.attempts)} attempts`, outputs.skipped);
  if (outputs.skipped !== null) skipped.push(outputs.skipped);
  if (outputs.attempts > 0) {
    rows.push({
      id: 'outputs/attempts',
      source: 'outputs',
      label: `${formatCount(outputs.attempts)} attempts reconstructed from outputs/`,
      detail: outputs.folders[0] ?? 'outputs/',
      inference: 'your finished fits, as attempts with their config, their timing and their exit codes',
    });
  }

  /**
   * Datasets this product can read and open.
   *
   * Two places, because a dataset lives in one of them: the Hugging Face cache, where a download
   * puts it, and the home, where a copy ends up. The cache is shallow by construction and the home
   * is walked one level deeper than the outputs walk reaches, because `repo/datasets/name/meta` is
   * five directories down and a bound that cannot see where the thing lives is not a bound but a
   * blindfold. The entry count is the real bound; the depth only decides what shape is reachable.
   */
  markReading('datasets');
  const hub = path.join(home, '.cache', 'huggingface', 'hub');
  const datasets = await readDatasets([hub, home, ...roots], maxEntries, maxDepth + 1);
  settle(
    'datasets',
    datasets.total === 0 ? 'no LeRobot dataset found' : `${formatCount(datasets.total)} datasets`,
    datasets.skipped,
  );
  if (datasets.skipped !== null && datasets.total > 0) skipped.push(datasets.skipped);
  for (const dataset of datasets.datasets) {
    rows.push({
      id: `datasets/${dataset.root}`,
      source: 'datasets',
      label: `${formatCount(dataset.episodes)} episodes · ${formatCount(dataset.tasks)} ${
        dataset.tasks === 1 ? 'task' : 'tasks'
      } · ${dataset.name}`,
      detail: dataset.root,
      inference: 'open it here and the episodes, the tasks and the config are read from your own disk',
      openRoot: dataset.root,
    });
  }

  // The repository itself.
  markReading('repository');
  const repository = request.repository ?? null;
  if (repository !== null && (await exists(path.join(repository, 'pyproject.toml')))) {
    try {
      const text = await readFile(path.join(repository, 'pyproject.toml'), 'utf8');
      const lerobot = /lerobot/i.test(text);
      settle('repository', lerobot ? 'a LeRobot project' : 'a project', null);
      rows.push({
        id: 'repository/project',
        source: 'repository',
        label: lerobot ? 'a LeRobot project, with its configs' : 'a project, with its configs',
        detail: repository,
        inference: 'the configs a change is composed against, read from the repository you already have',
      });
    } catch (error) {
      settle('repository', null, `could not read pyproject.toml: ${(error as Error).message}`);
      skipped.push(`could not read pyproject.toml: ${(error as Error).message}`);
    }
  } else {
    settle('repository', 'no repository open', null);
  }

  // The keybindings, which decide whether the keyboard feels like anybody's.
  markReading('keybindings');
  const keys = path.join(home, '.config', 'kepler', 'keymap.json');
  if (await exists(keys)) {
    settle('keybindings', 'your keymap', null);
    rows.push({
      id: 'keybindings/keymap',
      source: 'keybindings',
      label: 'your own keymap, from ~/.config/kepler/keymap.json',
      detail: keys,
      inference: 'the keys you already use, kept instead of replaced',
    });
  } else {
    settle('keybindings', 'nothing bound yet', null);
  }

  return {
    version: ADOPTION_VERSION,
    scannedAt: request.now ?? new Date().toISOString(),
    rows,
    progress,
    skipped,
    historyLines: history.lines,
  };
}
