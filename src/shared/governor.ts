/**
 * The pixel budget.
 *
 * A wall of cameras does not fail because a session is open; it fails because the
 * decoder runs out of pixels per second. So the governor budgets megapixels and
 * not streams: every tile is priced at the resolution it is actually decoded at,
 * the three most recently scrubbed get full resolution, the rest fall to a 640 by
 * 360 proxy, a tile being scrubbed falls to a 96 pixel thumbnail at four frames a
 * second, and anything that still does not fit is refused by name rather than
 * going black.
 *
 * The arithmetic lives in the main process because it is a fact about the machine,
 * not about a panel, and the wall reads it over one call.
 */

export const BUDGET_MP_PER_SECOND = 600;
export const MAX_FULL_TILES = 3;
export const PROXY = { width: 640, height: 360 } as const;
export const THUMBNAIL = { longEdge: 96, fps: 4 } as const;

export type TileRung = 'full' | 'proxy' | 'thumb';

export interface TileDemand {
  readonly id: string;
  /** What the wall calls it, so a demotion can name the tile rather than an id. */
  readonly name: string;
  /** The source resolution, before any rung is applied. */
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  /** When this tile was last scrubbed, epoch milliseconds. Drives eviction order. */
  readonly lastScrubbed: number;
}

export interface TileAllocation {
  readonly id: string;
  readonly name: string;
  readonly rung: TileRung;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly mpPerSecond: number;
  /** What the tile asked for: full when it was the requested tile, proxy otherwise. */
  readonly requested: TileRung;
}

export interface Demotion {
  readonly id: string;
  readonly name: string;
  readonly from: TileRung;
  readonly to: TileRung;
  /** A sentence the wall can print. */
  readonly reason: string;
}

export interface Refusal {
  readonly id: string;
  readonly name: string;
  readonly reason: string;
}

export interface BudgetReport {
  readonly budgetMpPerSecond: number;
  readonly usedMpPerSecond: number;
  readonly headroomMpPerSecond: number;
  readonly tiles: readonly TileAllocation[];
  readonly demoted: readonly Demotion[];
  readonly refused: readonly Refusal[];
}

export interface AllocateRequest {
  readonly tiles: readonly TileDemand[];
  /** A tile the operator just opened at full size, if any. */
  readonly requestFull?: string;
}

export function mpPerSecond(width: number, height: number, fps: number): number {
  return (width * height * fps) / 1_000_000;
}

/** Fits the source inside a box, keeping its aspect and never enlarging it. */
export function fitWithin(
  width: number,
  height: number,
  box: { readonly width: number; readonly height: number },
): { width: number; height: number } {
  const scale = Math.min(box.width / width, box.height / height, 1);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export function thumbnailSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(THUMBNAIL.longEdge / width, THUMBNAIL.longEdge / height, 1);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}
