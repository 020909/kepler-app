/**
 * The renderer's only door out of itself. One method per fact or action the
 * interface needs from the main process, and nothing else.
 */
import type { DatasetIndex } from './lerobot.ts';

export const PLATFORMS = ['darwin', 'win32', 'linux'] as const;

export type Platform = (typeof PLATFORMS)[number];

export interface KeplerBridge {
  readonly version: string;
  readonly platform: Platform;
  /** Opens a dataset folder and returns the index computed from it. */
  openDataset(root: string): Promise<DatasetIndex>;
}
