/**
 * Reading the take table out of a dataset's own parquet (spec 2.7).
 *
 * One row per episode, and the columns are computed from the frames rather than copied from a
 * description: `stalled` is every `observation.state` component held still for
 * three frames or more, `max_joint_margin` is the largest absolute reading in the episode, and
 * `verdict` is the judgement in force on that episode, joined from the folder's own ledger.
 *
 * The read is bounded and says so. A dataset with 1,693 episodes is a table nobody types a
 * filter over in one breath, and reading every frame of a 273,465-frame export before the first
 * row appears would make the query a thing to wait for. The default reads the first 500
 * episodes; `complete` and the count of what was read travel with the rows so a surface prints
 * "500 of 1,693 takes read" rather than implying it asked everything.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { TakeChip, TakeRow, TakeTable } from '../../shared/takes.ts';
import { readDatasetIndex } from '../lerobot/index.ts';
import { hasColumn, parquetColumns, readParquetRows, toNumber } from '../lerobot/parquet.ts';
import { wilson } from '../../shared/stats.ts';

/** The shortest run of frozen frames that is a stall rather than a sampling coincidence. */
export const STALL_MIN_FRAMES = 3;

/**
 * How little every joint may move per frame and still count as frozen.
 *
 * Bitwise equality is the wrong test on a recorded arm: over libero's first data chunk no joint
 * repeats a value exactly, while the whole arm holds within 1e-4 for a frame or two in most
 * takes. The tolerance is stated here so the column can be argued with rather than trusted, and
 * a take whose longest frozen run is two frames is a take where nothing stalled.
 */
export const STALL_TOLERANCE = 1e-4;

export interface TakeTableOptions {
  /** How many episodes to read, at most. Defaults to 500. */
  readonly limit?: number;
  /** How long the read may take. Defaults to 10 seconds, as the audit's does. */
  readonly budgetMs?: number;
  /** The judgement in force per episode, joined from the folder's ledger. */
  readonly verdicts?: ReadonlyMap<number, string>;
}

const NO_STATE = 'this dataset has no observation.state column, so no take in it carries a joint reading';

function vector(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => toNumber(entry));
}

/**
 * The longest run in which the arm stood still.
 *
 * One frame of a take is frozen when every joint is within `tolerance` of where it was the frame
 * before, so a recording whose numbers drift by encoder noise is still a recorded stillness.
 * Returns the run's length and the frame it starts at; a take with fewer than two frames has no
 * run to measure and answers zero, which reads as "no stall" rather than "the arm moved".
 */
export function longestFreeze(
  states: readonly (readonly number[])[],
  tolerance: number = STALL_TOLERANCE,
): { frames: number; from: number } {
  const froze = (at: number): boolean => {
    const now = states[at];
    const before = states[at - 1];
    if (now === undefined || before === undefined) return false;
    const width = Math.min(now.length, before.length);
    for (let joint = 0; joint < width; joint += 1) {
      if (Math.abs((now[joint] ?? Number.NaN) - (before[joint] ?? 0)) > tolerance) return false;
    }
    return width > 0;
  };
  let best = 0;
  let from = -1;
  let runStart = 0;
  for (let at = 1; at <= states.length; at += 1) {
    const held = at < states.length && froze(at);
    if (held) continue;
    const run = at - runStart;
    if (run > best) {
      best = run;
      from = runStart;
    }
    runStart = at;
  }
  return { frames: best, from: from < 0 ? -1 : from };
}

function maximum(values: readonly number[]): number | null {
  let best: number | null = null;
  for (const value of values) {
    if (!Number.isFinite(value)) continue;
    if (best === null || Math.abs(value) > best) best = Math.abs(value);
  }
  return best;
}

/**
 * Reads the table.
 *
 * Every episode the dataset declares appears when `limit` is larger than the episode count; when
 * it is not, the rows are the first `limit` by episode index, and `complete` is false. A folder
 * that cannot be read at all is a table with the sentence and no rows, never an exception the
 * panel has to turn into one.
 */
export async function readTakeTable(root: string, options: TakeTableOptions = {}): Promise<TakeTable> {
  const started = Date.now();
  const limit = options.limit ?? 500;
  const budget = options.budgetMs ?? 10_000;

  let index;
  try {
    index = await readDatasetIndex(root);
  } catch (error) {
    return {
      root,
      rows: [],
      read: 0,
      total: 0,
      complete: false,
      frames: 0,
      elapsedMs: Date.now() - started,
      absence: error instanceof Error ? error.message : String(error),
      keptRate: null,
    };
  }

  const fps = index.info.fps > 0 ? index.info.fps : 0;
  const episodesByFile = new Map<string, Set<number>>();
  for (const episode of index.episodes) {
    const file = templatePath(index.info.dataPath, episode.dataChunk, episode.dataFile);
    const set = episodesByFile.get(file);
    if (set === undefined) episodesByFile.set(file, new Set([episode.index]));
    else set.add(episode.index);
  }

  const meta = new Map(index.episodes.map((episode) => [episode.index, episode]));
  /** What a recorded session's own rows say about each take, when this is one of its sessions. */
  const recorded = new Map<number, string>();
  for (const take of index.info.recorded?.takes ?? []) {
    if (take.status === 'kept') recorded.set(take.index, 'pass');
    else if (take.status === 'discarded' || take.status === 'incomplete') recorded.set(take.index, 'fail');
  }
  const rows: TakeRow[] = [];
  let frames = 0;
  let stateAbsence: string | null = null;

  for (const file of index.dataFiles) {
    const wanted = episodesByFile.get(file);
    if (wanted === undefined || wanted.size === 0) continue;
    const absolute = path.join(root, file);
    const columns = await parquetColumns(absolute).catch(() => new Set<string>());
    if (!hasColumn(columns, 'observation.state')) stateAbsence = NO_STATE;
    const wantedColumns = ['episode_index', 'observation.state'].filter((name) => hasColumn(columns, name));
    if (!hasColumn(columns, 'episode_index')) continue;
    const read = await readParquetRows(absolute, wantedColumns);

    const byEpisode = new Map<number, Record<string, unknown>[]>();
    for (const row of read) {
      const episode = toNumber(row['episode_index']);
      if (!wanted.has(episode)) continue;
      const list = byEpisode.get(episode);
      if (list === undefined) byEpisode.set(episode, [row]);
      else list.push(row);
    }

    for (const episode of [...byEpisode.keys()].sort((left, right) => left - right)) {
      if (rows.length >= limit || Date.now() - started > budget) break;
      const episodeRows = byEpisode.get(episode) ?? [];
      const states = episodeRows.map((row) => vector(row['observation.state']));
      const declared = meta.get(episode);
      const count = declared !== undefined && declared.length > 0 ? declared.length : states.length;
      frames += states.length;
      const answered = states.some((state) => state.some((value) => Number.isFinite(value)));
      const hold = answered ? longestFreeze(states) : { frames: 0, from: -1 };
      const task = declared?.tasks[0] ?? index.tasks[0] ?? null;
      rows.push({
        take_id: episode,
        task,
        frames: count,
        seconds: fps > 0 ? count / fps : 0,
        stalled: answered ? hold.frames >= STALL_MIN_FRAMES : null,
        max_joint_margin: answered ? maximum(states.flat()) : null,
        // A recorded session knows what became of each take, and wrote it into its own metadata: a
        // take the operator discarded is a `fail` here with or without a person judging it again. A
        // verdict a person recorded in this profile still wins, because the recorder made a fact.
        verdict: options.verdicts?.get(episode) ?? recorded.get(episode) ?? 'none',
        worst_frame: answered && hold.frames >= STALL_MIN_FRAMES ? hold.from : null,
      });
    }
    if (rows.length >= limit || Date.now() - started > budget) break;
  }

  rows.sort((left, right) => left.take_id - right.take_id);
  const judged = rows.filter((row) => row.verdict !== 'none');
  const passed = judged.filter((row) => row.verdict === 'pass').length;
  const absence =
    rows.length === 0
      ? index.episodes.length === 0
        ? 'this dataset declares no episodes, so there is no take to query'
        : 'no data chunk held a row for the episodes this dataset declares'
      : stateAbsence;

  return {
    root,
    rows,
    read: rows.length,
    total: index.episodes.length,
    complete: rows.length >= index.episodes.length,
    frames,
    elapsedMs: Date.now() - started,
    absence,
    keptRate: judged.length === 0 ? null : wilson(passed, judged.length),
  };
}

/**
 * The file an episode's frames live in, from the metadata's own path template.
 *
 * Exported because it is the one place this layout is spelled out: a reader that resolves the
 * template itself is a second copy of the rule, and the two drift.
 */
export function templatePath(template: string, chunk: number, file: number): string {
  return template
    .replace(/\{chunk_index:0?(\d+)d\}/, (_match, width: string) => String(chunk).padStart(Number(width), '0'))
    .replace(/\{file_index:0?(\d+)d\}/, (_match, width: string) => String(file).padStart(Number(width), '0'));
}

/**
 * The saved questions, as a small file the application owns.
 *
 * A chip is a question, not a folder: the same chip is offered for whichever dataset is open,
 * because "every take that stalled" is a question about any dataset at all. The file is rewritten whole on every save: a few hundred bytes of JSON, and a
 * half-written chip file would be worse than a slow save.
 */
export class TakeQueryBook {
  private readonly file: string;

  constructor(file: string) {
    this.file = file;
  }

  list(): TakeChip[] {
    let text: string;
    try {
      text = readFileSync(this.file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
    if (text.trim() === '') return [];
    const parsed: unknown = JSON.parse(text);
    if (!Array.isArray(parsed)) {
      throw new Error(`${this.file} is not a list of saved questions, so nothing can be read from it`);
    }
    return parsed.filter(isChip);
  }

  save(request: { readonly name: string; readonly query: TakeChip['query'] }): TakeChip {
    const name = request.name.trim();
    if (name === '') {
      throw new Error('a saved question needs a name, so the next person can tell two chips apart');
    }
    const chips = this.list();
    const existing = chips.find((chip) => chip.name.toLowerCase() === name.toLowerCase());
    const chip: TakeChip = {
      id: existing?.id ?? `chip-${(chips.length + 1).toString().padStart(2, '0')}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)}`,
      name,
      query: request.query,
      savedAt: new Date().toISOString(),
    };
    const next = existing === undefined ? [...chips, chip] : chips.map((entry) => (entry.id === chip.id ? chip : entry));
    mkdirSync(path.dirname(this.file), { recursive: true });
    writeFileSync(this.file, `${JSON.stringify(next, null, 2)}\n`);
    return chip;
  }

  remove(id: string): TakeChip[] {
    const next = this.list().filter((chip) => chip.id !== id);
    mkdirSync(path.dirname(this.file), { recursive: true });
    writeFileSync(this.file, `${JSON.stringify(next, null, 2)}\n`);
    return next;
  }
}

function isChip(value: unknown): value is TakeChip {
  if (value === null || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return typeof record['id'] === 'string' && typeof record['name'] === 'string' && typeof record['query'] === 'object';
}
