/**
 * The renderer's only door out of itself. One method per fact or action the
 * interface needs from the main process, and nothing else.
 */
import type { AllocateRequest, BudgetReport } from './governor.ts';
import type { FossilIndexView } from './fossil.ts';
import type { DatasetIndex } from './lerobot.ts';

export const PLATFORMS = ['darwin', 'win32', 'linux'] as const;

export type Platform = (typeof PLATFORMS)[number];

export interface KeplerBridge {
  readonly version: string;
  readonly platform: Platform;
  /** Opens a dataset folder and returns the index computed from it. */
  openDataset(root: string): Promise<DatasetIndex>;
  /** Asks the machine what it can decode at, for a set of camera tiles. */
  allocateBudget(request: AllocateRequest): Promise<BudgetReport>;
  /** Reads a lab's train and eval history and returns the index, parsed. */
  fossilIndex(root: string): Promise<FossilIndexView>;
}
