import { isLerobotV2, lerobotV2Videos, readLerobotV2 } from '../data/lerobot-v2.ts';
import { lerobotV3Videos, type VideoSegment } from '../data/lerobot-v3-videos.ts';
import { anyDatasetQuality } from '../data/any.ts';
import { isZarrDataset, readZarrDataset, zarrFrameAt } from '../data/zarr.ts';
import { pngDataUrl } from '../data/png.ts';
import { userInfo } from 'node:os';
import path from 'node:path';
import type { IpcMain } from 'electron';
import { listReferenceSets, type ReferenceSetListing } from '../data/index.ts';
import { sliceDataset, writeSlice } from '../data/datasets.ts';
import { planSurgery, type SurgeryPlan } from '../data/surgery.ts';
import { attributeRollout, type AttributeAnswer } from '../attribution/nearest.ts';
import { inspectEpisode, type InspectEpisode } from '../inspect/episode.ts';
import { recordExclusion } from '../exclusions/index.ts';
import { planNewVersion, writeNewVersion, type NewVersionAnswer } from '../data/edit.ts';
import { diffDatasets, type DatasetDiff } from '../data/diff.ts';
import { isMcapRecording, mcapCameras, mcapFiles, mcapFrameAt, readMcapRecording } from '../data/mcap.ts';
import { hdf5FrameAt, isHdf5Dataset, readHdf5Dataset } from '../data/hdf5.ts';
import { signalsOf } from '../data/recordings.ts';
import { isRldsDataset, readRldsDataset, rldsFrameAt } from '../data/rlds.ts';
import { readEpisodeSignals, type DatasetQuality, type EpisodeSignal, type QualityFlagCode } from '../data/quality.ts';
import type { ExclusionReason } from '../../shared/exclusion.ts';

export const DATA_SETS_READ = 'kepler:data:sets';
/** K31 (M2): ranked data quality, an exclusion into the ledger, and a saved slice. */
export const DATA_QUALITY = 'kepler:data:quality';
/** Preview a Surgery plan: the command and the provenance, with no write of any kind. */
export const DATA_SURGERY_PREVIEW = 'kepler:data:surgery-preview';
/** A3: the training demonstrations closest to one rollout, computed on the CPU. */
export const ATTRIBUTE_NEAREST = 'kepler:attribute:nearest';
/** B5: one episode's own indices, arrivals and camera spans, for the Inspect station. */
export const INSPECT_EPISODE = 'kepler:inspect:episode';
export const DATA_EXCLUDE = 'kepler:data:exclude';
export const DATA_SAVE_SLICE = 'kepler:data:save-slice';
export const DATA_NEW_VERSION = 'kepler:data:new-version';
export const DATA_DIFF = 'kepler:data:diff';
export const DATA_EPISODE = 'kepler:data:episode';
/** K31: a ROS 2 recording's camera frame at a time, as recorded (JPEG or PNG), for Data's frame view. */
export const DATA_FRAME = 'kepler:data:frame';
/** K31: a LeRobot v2 episode's camera videos (one mp4 per camera), by absolute path. */
export const DATA_VIDEOS = 'kepler:data:videos';

function folder(root: unknown): string {
  if (typeof root !== 'string' || root.trim() === '' || !path.isAbsolute(root)) {
    throw new Error('Kepler needs a dataset folder for this');
  }
  return root;
}

/** The ledger reason a quality flag is filed under; the closed list's own words where one fits. */
export function reasonFor(code: QualityFlagCode | null): ExclusionReason {
  if (code === 'short') return 'cut-short';
  if (code === 'gaps') return 'camera-stall';
  return 'low-quality';
}

/** The last dataset read for plotting, so stepping between its episodes does not re-read the files. */
let plotted: { root: string; signals: Map<number, EpisodeSignal> } | null = null;

export interface ExcludeAnswer {
  readonly excluded: boolean;
  readonly sentence: string;
}

export function registerDataIpc(ipcMain: IpcMain, userData = ''): void {
  ipcMain.handle(DATA_SETS_READ, (_event, root: unknown): Promise<ReferenceSetListing> => {
    if (typeof root !== 'string' || root.trim() === '') {
      throw new Error('Kepler needs a dataset folder to list reference sets for');
    }
    return listReferenceSets(root);
  });
  /** K31: a folder of MCAP recordings gets the same ranking as a LeRobot dataset. */
  /**
   * The Surgery hand-off: a ranking can name the episodes worth dropping, and this answers with the
   * exact LeRobot command and an undo, but it writes nothing. The person still reviews and runs it.
   */
  ipcMain.handle(DATA_SURGERY_PREVIEW, (_event, raw: { root?: unknown; episodes?: unknown }): SurgeryPlan => {
    const source = folder(raw?.root);
    const episodes = Array.isArray(raw?.episodes) ? raw.episodes.map((entry) => Number(entry)).filter((entry) => Number.isInteger(entry) && entry >= 0) : [];
    if (episodes.length === 0) throw new Error('Name at least one episode to drop, so the preview can plan it.');
    return planSurgery({ source, episodes });
  });

  ipcMain.handle(ATTRIBUTE_NEAREST, async (_event, raw: { root?: unknown; episode?: unknown; budgetMs?: unknown }): Promise<AttributeAnswer> => {
    const source = folder(raw?.root);
    const episode = Number(raw?.episode);
    if (!Number.isInteger(episode) || episode < 0) throw new Error('Nearest demonstrations needs the rollout episode number.');
    const budgetMs = typeof raw?.budgetMs === 'number' && Number.isFinite(raw.budgetMs) ? Math.max(1_000, Math.min(120_000, raw.budgetMs)) : undefined;
    return attributeRollout(source, episode, budgetMs === undefined ? {} : { budgetMs });
  });

  ipcMain.handle(INSPECT_EPISODE, async (_event, raw: { root?: unknown; episode?: unknown }): Promise<InspectEpisode> => {
    const source = folder(raw?.root);
    const episode = Number(raw?.episode);
    if (!Number.isInteger(episode) || episode < 0) throw new Error('Inspect needs an episode number, which is a whole number from zero.');
    return inspectEpisode(source, episode);
  });

  ipcMain.handle(DATA_QUALITY, async (_event, raw: { root?: unknown }): Promise<DatasetQuality> => {
    return anyDatasetQuality(folder(raw?.root));
  });
  /**
   * An exclusion is a row in the dataset's append-only ledger against the newest pinned reference
   * set; the files are never touched. With no pinned set there is nothing for it to apply to, and
   * the answer says so instead of pretending.
   */
  ipcMain.handle(DATA_EXCLUDE, async (_event, raw: { root?: unknown; episode?: unknown; flag?: unknown }): Promise<ExcludeAnswer> => {
    const root = folder(raw?.root);
    const episode = Number(raw?.episode);
    if (!Number.isInteger(episode) || episode < 0) throw new Error('That is not an episode number.');
    const sets = await listReferenceSets(root);
    const newest = sets.sets[0];
    if (newest === undefined) {
      return { excluded: false, sentence: 'Pin a reference set first (Evaluate › Create from dataset), so the exclusion has a set of episodes to apply to.' };
    }
    const code = typeof raw?.flag === 'string' ? (raw.flag as QualityFlagCode) : null;
    const written = await recordExclusion({ datasetRoot: root, setRoot: newest.root, episode, kind: 'exclude', reason: reasonFor(code), actor: userInfo().username });
    return { excluded: true, sentence: `Episode ${String(episode)} is excluded from every slice and comparison over this set; the row is in ${written.path} and the files are untouched.` };
  });
  /** A new version without these episodes, written by LeRobot's own editor; never an edit in place. */
  ipcMain.handle(DATA_NEW_VERSION, async (_event, raw: { root?: unknown; episodes?: unknown }): Promise<NewVersionAnswer> => {
    const root = folder(raw?.root);
    const episodes = Array.isArray(raw?.episodes) ? raw.episodes.map(Number) : [];
    return writeNewVersion(userData, planNewVersion(root, episodes));
  });
  /** One episode's recorded timestamps, states and actions, for the joint plot under the video. */
  ipcMain.handle(DATA_VIDEOS, async (_event, raw: { root?: unknown; episode?: unknown }): Promise<VideoSegment[]> => {
    if (typeof raw?.root !== 'string' || !path.isAbsolute(raw.root)) return [];
    const episode = Number(raw.episode);
    if (!Number.isInteger(episode) || episode < 0) return [];
    return (await isLerobotV2(raw.root)) ? lerobotV2Videos(raw.root, episode) : lerobotV3Videos(raw.root, episode);
  });
  ipcMain.handle(DATA_FRAME, async (_event, raw: { root?: unknown; episode?: unknown; seconds?: unknown; topic?: unknown }): Promise<{ topic: string; cameras: string[]; dataUrl: string; at: number } | null> => {
    if (typeof raw?.root !== 'string' || !path.isAbsolute(raw.root)) return null;
    const seconds0 = Number(raw.seconds);
    const when = Number.isFinite(seconds0) ? seconds0 : 0;
    const camera = typeof raw.topic === 'string' ? raw.topic : undefined;
    /** K31: datasets that store cameras as arrays (HDF5, Zarr) are encoded to PNG one frame at a time. */
    if ((await isZarrDataset(raw.root)) || (await isHdf5Dataset(raw.root))) {
      const read = (await isZarrDataset(raw.root)) ? zarrFrameAt : hdf5FrameAt;
      const frame = await read(raw.root, Number(raw.episode), when, camera).catch(() => null);
      return frame === null ? null : { topic: frame.topic, cameras: frame.cameras, dataUrl: pngDataUrl(frame.png), at: frame.at };
    }
    if (await isRldsDataset(raw.root)) {
      const frame = await rldsFrameAt(raw.root, Number(raw.episode), when, camera).catch(() => null);
      return frame === null ? null : { topic: frame.topic, cameras: frame.cameras, dataUrl: `data:${frame.mime};base64,${Buffer.from(frame.bytes).toString('base64')}`, at: frame.at };
    }
    if (!(await isMcapRecording(raw.root))) return null;
    const files = await mcapFiles(raw.root);
    const file = files[Number(raw.episode)];
    if (file === undefined) return null;
    const seconds = Number(raw.seconds);
    const frame = await mcapFrameAt(file, Number.isFinite(seconds) ? seconds : 0, typeof raw.topic === 'string' ? raw.topic : undefined).catch(() => null);
    if (frame === null) return null;
    return { topic: frame.topic, cameras: await mcapCameras(file), dataUrl: `data:${frame.mime};base64,${Buffer.from(frame.bytes).toString('base64')}`, at: frame.at };
  });
  ipcMain.handle(DATA_EPISODE, async (_event, raw: { root?: unknown; episode?: unknown }): Promise<EpisodeSignal | null> => {
    /** A plot is optional: a root this cannot read answers nothing rather than an error per row. */
    if (typeof raw?.root !== 'string' || !path.isAbsolute(raw.root)) return null;
    const root = raw.root;
    if (plotted === null || plotted.root !== root) {
      const read = (await isLerobotV2(root))
        ? await readLerobotV2(root).then((recording) => ({ signals: signalsOf(recording) })).catch(() => ({ signals: [] as EpisodeSignal[] }))
        : (await isZarrDataset(root))
        ? await readZarrDataset(root).then((recording) => ({ signals: signalsOf(recording) })).catch(() => ({ signals: [] as EpisodeSignal[] }))
        : (await isRldsDataset(root))
        ? await readRldsDataset(root).then((recording) => ({ signals: signalsOf(recording) })).catch(() => ({ signals: [] as EpisodeSignal[] }))
        : (await isHdf5Dataset(root))
        ? await readHdf5Dataset(root).then((recording) => ({ signals: signalsOf(recording) })).catch(() => ({ signals: [] as EpisodeSignal[] }))
        : (await isMcapRecording(root))
        ? await readMcapRecording(root)
            .then(({ episodes }) => ({ signals: episodes.map((episode, index) => ({ episode: index, timestamps: episode.timestamps, states: episode.states, actions: episode.actions })) }))
            .catch(() => ({ signals: [] as EpisodeSignal[] }))
        : await readEpisodeSignals(root).catch(() => ({ signals: [] as EpisodeSignal[], fps: 0, total: 0 }));
      plotted = { root, signals: new Map(read.signals.map((signal) => [signal.episode, signal])) };
    }
    return plotted.signals.get(Number(raw?.episode)) ?? null;
  });
  ipcMain.handle(DATA_DIFF, async (_event, raw: { left?: unknown; right?: unknown }): Promise<DatasetDiff> => diffDatasets(folder(raw?.left), folder(raw?.right)));
  ipcMain.handle(DATA_SAVE_SLICE, async (_event, raw: { root?: unknown; episodes?: unknown }): Promise<{ path: string; sentence: string }> => {
    const root = folder(raw?.root);
    const episodes = Array.isArray(raw?.episodes) ? raw.episodes.map(Number).filter((value) => Number.isInteger(value) && value >= 0) : [];
    if (episodes.length === 0) throw new Error('A slice needs at least one episode.');
    const slice = sliceDataset({ datasetId: root, episodes, at: new Date().toISOString() });
    const file = writeSlice(path.join(root, '.kepler', 'slices'), slice);
    return { path: file, sentence: `${String(slice.episodes.length)} episodes saved as ${slice.id} in ${file}.` };
  });
}
