/**
 * Reading a dataset's simultaneity evidence, from the columns it actually has.
 *
 * The dataset decides the answer. A LeRobot export keeps the picture as an mp4 with a frame rate and
 * the telemetry as a parquet column with a timestamp per row, and the only thing joining them is the
 * row index — so the honest contract for one of those is *sync assumed · shared frame index*. A capture
 * that wrote per-frame camera stamps into the same clock domain as the telemetry is measurable, and then
 * the worst difference is a number.
 *
 * The reader refuses a folder it cannot read by name rather than answering `unknown`, because "I could
 * not open this" and "this carries nothing" are different statements and only one of them is about the
 * data.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { readDatasetIndex } from '../lerobot/index.ts';
import { hasColumn, parquetColumns, readParquetRows } from '../lerobot/parquet.ts';
import { contractFrom, type SyncContract, type SyncEvidence } from '../../shared/sync.ts';

/**
 * The columns a capture writes when it stamps frames in a shared clock domain. Any one of them is enough
 * to make the video measurable, and each is read as seconds.
 */
const VIDEO_STAMP_COLUMNS: readonly string[] = ['observation.images.capture_timestamp', 'capture_timestamp', 'video_timestamp', 'camera_timestamp'];

const numbers = (rows: readonly Record<string, unknown>[], name: string | null): number[] | null => {
  if (name === null) return null;
  const values = rows.map((row) => row[name]);
  if (values.some((value) => typeof value !== 'number')) return null;
  return values as number[];
};

export interface SyncReadOptions {
  /** How many rows to read. Defaults to the first episode's worth, or 500. */
  readonly rows?: number;
}

export async function readSyncContract(root: string, options: SyncReadOptions = {}): Promise<SyncContract> {
  const index = await readDatasetIndex(root).catch(() => null);
  if (index === null) {
    throw new Error(`no dataset could be read at ${path.resolve(root)}, so there is no simultaneity contract to state`);
  }
  const info = JSON.parse(await readFile(path.join(root, 'meta/info.json'), 'utf8').catch(() => '{}')) as {
    fps?: number;
  };
  const fps = typeof info.fps === 'number' ? info.fps : null;

  const first = index.dataFiles[0];
  if (first === undefined) {
    const evidence: SyncEvidence = { videoStamps: null, telemetryStamps: null, sharedIndex: false, fps };
    return contractFrom(evidence);
  }
  const file = path.join(root, first);
  const columns = await parquetColumns(file).catch(() => new Set<string>());
  const wanted = ['timestamp', 'frame_index', ...VIDEO_STAMP_COLUMNS].filter((name) => hasColumn(columns, name));
  const rows = await readParquetRows(file, wanted, { start: 0, end: options.rows ?? 500 });

  const videoColumn = VIDEO_STAMP_COLUMNS.find((name) => hasColumn(columns, name)) ?? null;
  const evidence: SyncEvidence = {
    videoStamps: numbers(rows, videoColumn),
    telemetryStamps: numbers(rows, 'timestamp'),
    sharedIndex: hasColumn(columns, 'frame_index'),
    fps,
  };
  return contractFrom(evidence);
}
