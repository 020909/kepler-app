import { existsSync } from 'node:fs';
import path from 'node:path';
import { hdf5Quality, isHdf5Dataset, readHdf5Dataset } from './hdf5.ts';
import { isMcapRecording, mcapQuality, readMcapRecording } from './mcap.ts';
import { datasetQuality, readEpisodeSignals, type DatasetQuality, type EpisodeSignal } from './quality.ts';
import { recordingQuality, signalsOf, type Recording } from './recordings.ts';
import { isRldsDataset, readRldsDataset, rldsQuality } from './rlds.ts';
import { isZarrDataset, readZarrDataset } from './zarr.ts';
import { isLerobotV2, readLerobotV2 } from './lerobot-v2.ts';
import { notADatasetSentence } from './not-a-dataset.ts';

/**
 * K31: the quality ranking for a dataset in any format Kepler opens, chosen by what the folder
 * holds: LeRobot (meta/info.json) first, then ROS 2 bags (MCAP), Zarr, HDF5 and RLDS. The Data
 * screen and the MCP server ask through here, so they cannot disagree about a folder.
 */
export async function anyDatasetQuality(root: string): Promise<DatasetQuality> {
  if (await isLerobotV2(root)) return recordingQuality(await readLerobotV2(root));
  if (existsSync(path.join(root, 'meta', 'info.json'))) return datasetQuality(root);
  if (await isMcapRecording(root)) return mcapQuality(root);
  if (await isZarrDataset(root)) return recordingQuality(await readZarrDataset(root));
  if (await isHdf5Dataset(root)) return hdf5Quality(root);
  if (await isRldsDataset(root)) return rldsQuality(root);
  throw new Error(await notADatasetSentence(root));
}

/**
 * K31: every episode's timestamps, states and actions, in any format Kepler opens, chosen the same
 * way as the ranking. The joint plot and the dataset diff read through here.
 */
export async function anyEpisodeSignals(root: string): Promise<{ signals: EpisodeSignal[]; fps: number }> {
  const fromRecording = (recording: Recording): { signals: EpisodeSignal[]; fps: number } => ({ signals: signalsOf(recording), fps: recording.fps });
  if (await isLerobotV2(root)) return fromRecording(await readLerobotV2(root));
  if (existsSync(path.join(root, 'meta', 'info.json'))) {
    const read = await readEpisodeSignals(root);
    return { signals: read.signals, fps: read.fps };
  }
  if (await isMcapRecording(root)) {
    const { episodes } = await readMcapRecording(root);
    const rates = episodes.filter((episode) => episode.error === undefined && episode.rateHz > 0).map((episode) => episode.rateHz).sort((a, b) => a - b);
    return {
      signals: episodes.map((episode, index) => ({ episode: index, timestamps: episode.timestamps, states: episode.states, actions: episode.actions })),
      fps: Math.round(rates[Math.floor(rates.length / 2)] ?? 0),
    };
  }
  if (await isZarrDataset(root)) return fromRecording(await readZarrDataset(root));
  if (await isHdf5Dataset(root)) return fromRecording(await readHdf5Dataset(root));
  if (await isRldsDataset(root)) return fromRecording(await readRldsDataset(root));
  const read = await readEpisodeSignals(root);
  return { signals: read.signals, fps: read.fps };
}
