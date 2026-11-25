/**
 * The audit, over a dataset on disk.
 *
 * It reads each episode's own chunk file through the same byte-range parquet reader
 * the episode table uses, so auditing a folder costs the two columns it needs rather
 * than the whole export.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { AuditFlag, AuditKind, AuditReport, EpisodeFrames } from '../../shared/audit.ts';
import { readDatasetIndex } from '../lerobot/index.ts';
import { hasColumn, parquetColumns, readParquetRows, toNumber } from '../lerobot/parquet.ts';
import { auditEpisode, checkDuplicateInitialStates } from './checks.ts';

const KINDS: readonly AuditKind[] = [
  'cadence',
  'skew',
  'joint-range',
  'duplicate-initial-state',
  'resolution',
  'stall',
];

function column(rows: readonly Record<string, unknown>[], name: string): unknown[] {
  return rows.map((row) => row[name]);
}

function vector(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => toNumber(entry));
}

export interface AuditOptions {
  readonly root: string;
  /** How many episodes to read. Defaults to every one in the first data chunk. */
  readonly episodes?: number;
  /** How long the scan may take before it reports what it has. Defaults to ten seconds. */
  readonly budgetMs?: number;
}

export async function auditDataset(options: AuditOptions): Promise<AuditReport> {
  const started = Date.now();
  const budget = options.budgetMs ?? 10_000;
  const index = await readDatasetIndex(options.root);
  const info = JSON.parse(await readFile(path.join(options.root, 'meta/info.json'), 'utf8')) as {
    fps?: number;
    frames_per_episode?: number;
    total_frames?: number;
    total_episodes?: number;
  };
  const fps = typeof info.fps === 'number' ? info.fps : 0;

  const files = index.dataFiles.slice(0, 1).map((file) => path.join(options.root, file));
  const wanted = options.episodes ?? Number.POSITIVE_INFINITY;

  /**
   * A bounded scan reads the rows it needs rather than the whole chunk. Without this, a
   * four-second budget still paid for parsing every frame in the file first, which is the
   * difference between a scan that answers in front of a room and one that does not.
   */
  const perEpisode =
    typeof info.frames_per_episode === 'number' && info.frames_per_episode > 0
      ? info.frames_per_episode
      : typeof info.total_frames === 'number' && typeof info.total_episodes === 'number' && info.total_episodes > 0
        ? Math.ceil(info.total_frames / info.total_episodes)
        : 0;
  const rowWindow =
    Number.isFinite(wanted) && perEpisode > 0
      ? { start: 0, end: Math.ceil(wanted as number) * perEpisode }
      : undefined;

  const episodes: EpisodeFrames[] = [];
  for (const file of files) {
    const columns = await parquetColumns(file);
    const wantedColumns = ['episode_index', 'frame_index', 'timestamp', 'observation.state', 'action'].filter(
      (name) => hasColumn(columns, name),
    );
    const rows = await readParquetRows(file, wantedColumns, rowWindow);
    const byEpisode = new Map<number, Record<string, unknown>[]>();
    for (const row of rows) {
      const episode = toNumber(row['episode_index']);
      const list = byEpisode.get(episode);
      if (list) list.push(row);
      else byEpisode.set(episode, [row]);
    }
    for (const [episode, episodeRows] of [...byEpisode.entries()].sort((a, b) => a[0] - b[0])) {
      if (episodes.length >= wanted || Date.now() - started > budget) break;
      episodes.push({
        episode,
        fps,
        timestamps: column(episodeRows, 'timestamp').map(toNumber),
        frameIndices: column(episodeRows, 'frame_index').map(toNumber),
        states: column(episodeRows, 'observation.state').map(vector),
        actions: column(episodeRows, 'action').map(vector),
      });
    }
    if (episodes.length >= wanted) break;
  }

  const flags: AuditFlag[] = [];
  for (const frames of episodes) flags.push(...auditEpisode(frames));
  flags.push(...checkDuplicateInitialStates(episodes));
  flags.sort((a, b) => (a.episode ?? -1) - (b.episode ?? -1) || (a.frame ?? -1) - (b.frame ?? -1) || a.kind.localeCompare(b.kind));

  const byKind = Object.fromEntries(KINDS.map((kind) => [kind, 0])) as Record<AuditKind, number>;
  for (const flag of flags) byKind[flag.kind] += 1;

  return {
    episodes: episodes.length,
    totalEpisodes: index.episodes.length,
    complete: episodes.length >= index.episodes.length,
    frames: episodes.reduce((total, frames) => total + frames.timestamps.length, 0),
    flags,
    byKind,
    elapsedMs: Date.now() - started,
  };
}

export { auditEpisode, checkDuplicateInitialStates } from './checks.ts';
