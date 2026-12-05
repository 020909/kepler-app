/**
 * Recordings in formats other than LeRobot's (K31): one shape for every reader, so the Data
 * screen's quality ranking, joint plot and worst-first view work the same on all of them.
 *
 *   mcap   ROS 2 / Isaac ROS recordings (src/main/data/mcap.ts)
 *   hdf5   robomimic, LIBERO, ALOHA and DROID datasets (src/main/data/hdf5.ts)
 *   rlds   RLDS / Open X-Embodiment TFDS shards (src/main/data/rlds.ts)
 *   zarr   Diffusion Policy and UMI replay buffers, .zarr or .zarr.zip (src/main/data/zarr.ts)
 */
import path from 'node:path';
import type { DatasetIndex } from '../../shared/lerobot.ts';
import { rankQuality, type DatasetQuality, type EpisodeSignal } from './quality.ts';

export interface RecordedEpisode {
  /** What a person calls it: the file, or the demo inside a file. */
  readonly name: string;
  readonly timestamps: readonly number[];
  readonly states: readonly (readonly number[])[];
  readonly actions: readonly (readonly number[])[];
  /** True when there was no action stream and the recorded motion stands in for it. */
  readonly motionOnly: boolean;
}

export interface Recording {
  readonly kind: 'mcap' | 'hdf5' | 'rlds' | 'zarr' | 'lerobot-v2';
  readonly root: string;
  readonly episodes: readonly RecordedEpisode[];
  /** Episodes on disk, read or not (a time budget may stop short). */
  readonly total: number;
  readonly fps: number;
  /** What was read from where, in one sentence ("state /joint_states, action /arm/command"). */
  readonly source: string;
  /** Said when the frame rate was not in the files and a layout's usual rate was assumed. */
  readonly assumedFps: string | null;
}

export function signalsOf(recording: Recording): EpisodeSignal[] {
  return recording.episodes.map((episode, index) => ({ episode: index, timestamps: episode.timestamps, states: episode.states, actions: episode.actions }));
}

export function recordingQuality(recording: Recording): DatasetQuality {
  const ranked = rankQuality(signalsOf(recording).filter((signal) => signal.actions.length > 0), recording.fps);
  const flagged = ranked.filter((episode) => episode.flags.length > 0).length;
  const unread = Math.max(0, recording.total - recording.episodes.length);
  const motionOnly = recording.episodes.filter((episode) => episode.motionOnly).length;
  const label = recording.kind === 'mcap' ? 'MCAP recordings' : recording.kind === 'rlds' ? 'RLDS episodes' : recording.kind === 'zarr' ? 'Zarr episodes' : recording.kind === 'lerobot-v2' ? 'LeRobot v2 episodes' : 'HDF5 episodes';
  return {
    root: recording.root,
    fps: recording.fps,
    episodes: ranked,
    unread,
    line: flagged === 0 ? `No quality flags in ${String(ranked.length)} ${recording.kind === 'mcap' ? 'recordings' : 'episodes'}` : `${String(flagged)} of ${String(ranked.length)} ${recording.kind === 'mcap' ? 'recordings' : 'episodes'} flagged`,
    sentence: `Kepler read ${String(ranked.length)} ${label} (${recording.source}) at ${String(recording.fps)} Hz and ranked them for idle time, frozen joints, smoothness, shaky motion, dropped frames, clipped commands and length.${recording.assumedFps === null ? '' : ` ${recording.assumedFps}`}${motionOnly > 0 ? ` ${String(motionOnly)} had no ${recording.kind === 'mcap' ? 'command topic' : 'action data'}, so their recorded motion was ranked instead.` : ''}${unread > 0 ? ` ${String(unread)} were not read within the time budget.` : ''}`,
  };
}

/** A recording in the shape the Data screen reads, one episode per recording or demo. */
export function recordingIndex(recording: Recording): DatasetIndex {
  if (recording.episodes.length === 0) throw new Error(`there is no readable episode under ${recording.root}`);
  let from = 0;
  const rows = recording.episodes.map((episode, index) => {
    const length = episode.timestamps.length;
    const row = { index, length, tasks: [episode.name], datasetFrom: from, datasetTo: from + length, dataChunk: 0, dataFile: index, videos: {} };
    from += length;
    return row;
  });
  const first = recording.episodes[0]!;
  return {
    root: recording.root,
    info: {
      codebaseVersion: recording.kind,
      robotType: recording.kind === 'mcap' ? 'ros2' : '',
      totalEpisodes: rows.length,
      totalFrames: from,
      totalTasks: rows.length,
      chunksSize: rows.length,
      fps: recording.fps,
      dataPath: recording.kind === 'mcap' ? '{episode}.mcap' : recording.kind === 'rlds' ? '{shard}.tfrecord' : recording.kind === 'zarr' ? 'data/{array}' : recording.kind === 'lerobot-v2' ? 'data/chunk-{episode_chunk:03d}/episode_{episode_index:06d}.parquet' : '{episode}.hdf5',
      videoPath: null,
      splits: {},
      features: {
        'observation.state': { dtype: 'float32', shape: [first.states[0]?.length ?? 0], names: null, isVideo: false },
        action: { dtype: 'float32', shape: [first.actions[0]?.length ?? 0], names: null, isVideo: false },
      },
      videoKeys: [],
      generated: null,
    },
    episodes: rows,
    tasks: rows.map((row) => row.tasks[0]!),
    dataFiles: [...new Set(recording.episodes.map((episode) => episode.name.split('#')[0]!))].map((name) => path.basename(name)),
    episodeFiles: [],
  };
}
