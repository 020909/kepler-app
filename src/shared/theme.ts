export type ThemeName = 'dark' | 'light';

export const THEMES: readonly ThemeName[] = ['dark', 'light'];

export const PLATFORMS = ['darwin', 'win32', 'linux'] as const;

export type Platform = (typeof PLATFORMS)[number];

import type { DatasetIndex } from './lerobot.ts';

export interface KeplerBridge {
  readonly version: string;
  readonly platform: Platform;
  setTheme(theme: ThemeName): void;
  /** Opens a dataset folder and returns the index computed from it. */
  openDataset(root: string): Promise<DatasetIndex>;
}
