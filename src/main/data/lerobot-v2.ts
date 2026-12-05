import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { expandTemplate } from '../lerobot/paths.ts';
import { readParquetRows } from '../lerobot/parquet.ts';
import type { RecordedEpisode, Recording } from './recordings.ts';

/**
 * K31: LeRobot v2.x datasets (codebase_version v2.0 / v2.1), the format LeRobot wrote until v3 and
 * most of the Hub still holds: one parquet per episode at the info's data_path template, episodes
 * listed in meta/episodes.jsonl. Kepler's full Data screen reads v3; a v2 dataset opens through the
 * recording path instead (episode list, quality ranking, joint plot), and says its videos are not
 * shown here, so a team can rank and plot its old data without converting it first.
 */

interface V2Info {
  readonly codebase_version?: string;
  readonly video_path?: string | null;
  readonly fps?: number;
  readonly data_path?: string;
  readonly chunks_size?: number;
  readonly total_episodes?: number;
  readonly total_videos?: number;
  readonly features?: Record<string, { dtype?: string }>;
}

async function info(root: string): Promise<V2Info | null> {
  try {
    return JSON.parse(await readFile(path.join(root, 'meta', 'info.json'), 'utf8')) as V2Info;
  } catch {
    return null;
  }
}

export async function isLerobotV2(root: string): Promise<boolean> {
  return /^v2/.test(String((await info(root))?.codebase_version ?? ''));
}

const numbers = (value: unknown): number[] => {
  if (Array.isArray(value)) return value.map(Number);
  if (ArrayBuffer.isView(value)) return Array.from(value as unknown as ArrayLike<number>, Number);
  return typeof value === 'number' ? [value] : [];
};

export async function readLerobotV2(root: string, budgetMs = 20_000): Promise<Recording> {
  const started = Date.now();
  const meta = await info(root);
  if (meta === null || !/^v2/.test(String(meta.codebase_version))) throw new Error(`${root} is not a LeRobot v2 dataset`);
  const fps = typeof meta.fps === 'number' && meta.fps > 0 ? meta.fps : 30;
  const template = meta.data_path ?? 'data/chunk-{episode_chunk:03d}/episode_{episode_index:06d}.parquet';
  const chunk = typeof meta.chunks_size === 'number' && meta.chunks_size > 0 ? meta.chunks_size : 1000;
  const listed = await readFile(path.join(root, 'meta', 'episodes.jsonl'), 'utf8').catch(() => null);
  const entries = (listed ?? '')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as { episode_index: number; tasks?: string[] })
    .sort((a, b) => a.episode_index - b.episode_index);
  const indices = entries.length > 0 ? entries.map((entry) => entry.episode_index) : Array.from({ length: meta.total_episodes ?? 0 }, (_, i) => i);
  const features = meta.features ?? {};
  const stateKey = 'observation.state' in features ? 'observation.state' : null;
  const actionKey = 'action' in features ? 'action' : null;
  if (stateKey === null && actionKey === null) throw new Error(`${root} has neither observation.state nor action`);
  const episodes: RecordedEpisode[] = [];
  for (const index of indices) {
    if (Date.now() - started > budgetMs) break;
    const file = path.join(root, expandTemplate(template, { episode_chunk: Math.floor(index / chunk), episode_index: index }));
    const rows = await readParquetRows(file, [stateKey, actionKey].filter((key): key is string => key !== null)).catch(() => null);
    if (rows === null) continue;
    const states = rows.map((row) => numbers(row[stateKey ?? actionKey!]));
    const actions = rows.map((row) => numbers(row[actionKey ?? stateKey!]));
    const task = entries.find((entry) => entry.episode_index === index)?.tasks?.[0];
    episodes.push({ name: task === undefined ? `episode ${String(index)}` : `${String(index)} · ${task}`, timestamps: states.map((_, i) => i / fps), states, actions, motionOnly: actionKey === null });
  }
  const videos = Object.values(features).filter((feature) => feature.dtype === 'video').length;
  return {
    kind: 'lerobot-v2',
    root,
    episodes,
    total: indices.length,
    fps,
    source: `LeRobot ${String(meta.codebase_version)}: state ${stateKey ?? actionKey!}${actionKey === null ? '' : `, action ${actionKey}`}${videos > 0 ? `; ${String(videos)} camera${videos === 1 ? '' : 's'}, one video per episode` : ''}`,
    assumedFps: null,
  };
}

/** K31: a v2 episode's camera videos, one mp4 per camera at the info's video_path template, those on disk. */
export async function lerobotV2Videos(root: string, episode: number): Promise<{ key: string; file: string }[]> {
  const meta = await info(root);
  if (meta === null || !/^v2/.test(String(meta.codebase_version)) || typeof meta.video_path !== 'string') return [];
  const chunk = typeof meta.chunks_size === 'number' && meta.chunks_size > 0 ? meta.chunks_size : 1000;
  const keys = Object.entries(meta.features ?? {}).filter(([, feature]) => feature.dtype === 'video').map(([key]) => key).sort();
  const { stat } = await import('node:fs/promises');
  const found: { key: string; file: string }[] = [];
  for (const key of keys) {
    const relative = meta.video_path.replace('{video_key}', key);
    const file = path.join(root, expandTemplate(relative, { episode_chunk: Math.floor(episode / chunk), episode_index: episode }));
    if ((await stat(file).catch(() => null))?.isFile() === true) found.push({ key, file });
  }
  return found;
}
