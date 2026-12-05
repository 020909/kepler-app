import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { isHdf5Dataset } from './hdf5.ts';
import { isLerobotV2 } from './lerobot-v2.ts';
import { isMcapRecording } from './mcap.ts';
import { isRldsDataset } from './rlds.ts';
import { isZarrDataset } from './zarr.ts';
import { existsSync } from 'node:fs';

/** Whether a folder is one Kepler opens, by any reader. */
export async function readsAsDataset(root: string): Promise<boolean> {
  if (existsSync(path.join(root, 'meta', 'info.json'))) return true;
  for (const check of [isLerobotV2, isMcapRecording, isZarrDataset, isHdf5Dataset, isRldsDataset]) {
    if (await check(root).catch(() => false)) return true;
  }
  return false;
}

/**
 * Beta: the sentence for a folder no reader takes. It names every format, not only LeRobot's
 * meta/info.json, and when a folder one level down is a dataset (a zip unpacked into its own folder,
 * the usual case) it names that folder.
 */
export async function notADatasetSentence(root: string): Promise<string> {
  const name = path.basename(root);
  let inside: string | null = null;
  try {
    const entries = await readdir(root, { withFileTypes: true });
    for (const entry of entries.slice(0, 200)) {
      if (entry.name.startsWith('.')) continue;
      const child = path.join(root, entry.name);
      if ((entry.isDirectory() || /\.(zarr\.zip|mcap|hdf5|h5)$/i.test(entry.name)) && (await readsAsDataset(child))) {
        inside = entry.name;
        break;
      }
    }
  } catch {
    // An unreadable folder gets the plain sentence.
  }
  const formats = 'LeRobot, ROS 2 bags (MCAP), HDF5, RLDS or Zarr';
  return inside === null
    ? `${name} has no dataset Kepler reads: it opens ${formats}`
    : `${name} has no dataset itself, but ${inside} inside it does: open that one`;
}
