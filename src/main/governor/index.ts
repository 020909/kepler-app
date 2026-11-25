import {
  BUDGET_MP_PER_SECOND,
  MAX_FULL_TILES,
  PROXY,
  THUMBNAIL,
  fitWithin,
  mpPerSecond,
  thumbnailSize,
  type BudgetReport,
  type Demotion,
  type Refusal,
  type TileAllocation,
  type TileDemand,
  type TileRung,
} from '../../shared/governor.ts';

interface RungCost {
  readonly rung: TileRung;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly mpPerSecond: number;
}

/** What a tile costs at each rung it could be decoded at. */
export function rungCosts(tile: TileDemand): RungCost[] {
  const proxy = fitWithin(tile.width, tile.height, PROXY);
  const thumb = thumbnailSize(tile.width, tile.height);
  return [
    {
      rung: 'full',
      width: tile.width,
      height: tile.height,
      fps: tile.fps,
      mpPerSecond: mpPerSecond(tile.width, tile.height, tile.fps),
    },
    {
      rung: 'proxy',
      width: proxy.width,
      height: proxy.height,
      fps: tile.fps,
      mpPerSecond: mpPerSecond(proxy.width, proxy.height, tile.fps),
    },
    {
      rung: 'thumb',
      width: thumb.width,
      height: thumb.height,
      fps: THUMBNAIL.fps,
      mpPerSecond: mpPerSecond(thumb.width, thumb.height, THUMBNAIL.fps),
    },
  ];
}

/**
 * Allocates rungs to a set of tiles inside one budget.
 *
 * Order decides everything and the order is recency: the tile the operator just
 * opened gets full resolution if the rule allows it, then the three most recently
 * scrubbed, then the rest at proxy, then anybody who still does not fit at a
 * thumbnail. The least recently scrubbed is therefore always the first to be
 * demoted, which is what makes the demotion explainable rather than surprising.
 */
export function allocate(
  tiles: readonly TileDemand[],
  options: { readonly requestFull?: string; readonly budget?: number } = {},
): BudgetReport {
  const budget = options.budget ?? BUDGET_MP_PER_SECOND;
  const requested = tiles.find((tile) => tile.id === options.requestFull) ?? null;
  const byRecency = tiles
    .filter((tile) => tile.id !== requested?.id)
    .sort((a, b) => b.lastScrubbed - a.lastScrubbed);

  /**
   * Who holds a full resolution slot before anything is allocated: the tile the
   * operator just opened, then the most recently scrubbed of the rest. The tile
   * pushed out of the last slot is the one whose demotion gets named, which is why
   * this is computed before the budget walk rather than discovered during it.
   */
  const fullSlots = new Set<string>();
  if (requested) fullSlots.add(requested.id);
  for (const tile of byRecency) {
    if (fullSlots.size >= MAX_FULL_TILES) break;
    fullSlots.add(tile.id);
  }
  const displaced = requested ? (byRecency[MAX_FULL_TILES - 1] ?? null) : null;

  let used = 0;
  const allocations: TileAllocation[] = [];
  const demoted: Demotion[] = [];
  const refused: Refusal[] = [];
  let fullTiles = 0;

  for (const tile of [...(requested ? [requested] : []), ...byRecency]) {
    const costs = rungCosts(tile);
    const holdsSlot = fullSlots.has(tile.id);
    const wanted: RungCost[] = holdsSlot ? costs : costs.slice(1);

    let chosen: RungCost | null = null;
    let reason: string | null = null;
    for (const cost of wanted) {
      if (cost.rung === 'full' && fullTiles >= MAX_FULL_TILES) {
        reason ??= `only ${MAX_FULL_TILES} tiles decode at full resolution`;
        continue;
      }
      if (used + cost.mpPerSecond > budget) {
        reason ??= 'the budget was already spent when this tile was allocated';
        continue;
      }
      chosen = cost;
      break;
    }

    if (chosen === null) {
      refused.push({
        id: tile.id,
        name: tile.name,
        reason: reason ?? 'this tile does not fit the budget at any resolution',
      });
      continue;
    }

    if (chosen.rung === 'full') fullTiles += 1;
    used += chosen.mpPerSecond;

    if (holdsSlot && chosen.rung !== 'full') {
      demoted.push({
        id: tile.id,
        name: tile.name,
        from: 'full',
        to: chosen.rung,
        reason: reason ?? `only ${MAX_FULL_TILES} tiles decode at full resolution`,
      });
    } else if (
      !holdsSlot &&
      displaced?.id === tile.id &&
      requested !== null &&
      chosen.rung !== 'full'
    ) {
      demoted.push({
        id: tile.id,
        name: tile.name,
        from: 'full',
        to: chosen.rung,
        reason: `${requested.name} was opened at full size, and only ${MAX_FULL_TILES} tiles decode at full resolution`,
      });
    }

    allocations.push({
      id: tile.id,
      name: tile.name,
      rung: chosen.rung,
      width: chosen.width,
      height: chosen.height,
      fps: chosen.fps,
      mpPerSecond: chosen.mpPerSecond,
      requested: tile.id === options.requestFull ? 'full' : 'proxy',
    });
  }

  return {
    budgetMpPerSecond: budget,
    usedMpPerSecond: used,
    headroomMpPerSecond: budget - used,
    tiles: allocations,
    demoted,
    refused,
  };
}

/** The bar print: `412 / 600 MP/s`, as the wall shows it. */
export function renderBudget(report: BudgetReport): string {
  return `${Math.round(report.usedMpPerSecond)} / ${Math.round(report.budgetMpPerSecond)} MP/s`;
}
