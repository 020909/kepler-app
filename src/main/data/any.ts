import { existsSync } from 'node:fs';
import path from 'node:path';
import { hdf5Quality, isHdf5Dataset } from './hdf5.ts';
import { isMcapRecording, mcapQuality } from './mcap.ts';
import { datasetQuality, type DatasetQuality } from './quality.ts';
import { recordingQuality } from './recordings.ts';
import { isRldsDataset, rldsQuality } from './rlds.ts';
import { isZarrDataset, readZarrDataset } from './zarr.ts';
import { isLerobotV2, readLerobotV2 } from './lerobot-v2.ts';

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
  return datasetQuality(root);
}
