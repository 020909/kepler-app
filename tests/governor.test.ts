// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { allocate, renderBudget, rungCosts } from '../src/main/governor/index.ts';
import {
  BUDGET_MP_PER_SECOND,
  MAX_FULL_TILES,
  type TileDemand,
} from '../src/shared/governor.ts';

function tile(index: number, overrides: Partial<TileDemand> = {}): TileDemand {
  return {
    id: `cam-${index}`,
    name: `observation.images.cam_${index}`,
    width: 1920,
    height: 1080,
    fps: 30,
    lastScrubbed: 1_000 - index,
    ...overrides,
  };
}

function nine(overrides: Partial<TileDemand> = {}): TileDemand[] {
  return Array.from({ length: 9 }, (_, index) => tile(index, overrides));
}

describe('the budget arithmetic', () => {
  it('prices a stream in megapixels a second', () => {
    expect(rungCosts(tile(0))[0]?.mpPerSecond).toBeCloseTo(62.208, 3);
  });

  it('fits a 1080p source to a 640 by 360 proxy', () => {
    const proxy = rungCosts(tile(0)).find((cost) => cost.rung === 'proxy');
    expect(proxy).toMatchObject({ width: 640, height: 360, fps: 30 });
  });

  it('holds a thumbnail at 96 pixels on its long edge and four frames a second', () => {
    const thumb = rungCosts(tile(0)).find((cost) => cost.rung === 'thumb');
    expect(thumb).toMatchObject({ width: 96, height: 54, fps: 4 });
  });

  it('never enlarges a source that is already smaller than a rung', () => {
    const small = rungCosts(tile(0, { width: 320, height: 180 }));
    expect(small.find((cost) => cost.rung === 'proxy')?.width).toBe(320);
  });
});

describe('nine 1080p tiles', () => {
  it('fit inside the budget with three at full resolution and six proxied', () => {
    const report = allocate(nine());
    expect(report.tiles).toHaveLength(9);
    expect(report.refused).toHaveLength(0);
    expect(report.usedMpPerSecond).toBeLessThanOrEqual(BUDGET_MP_PER_SECOND);
    expect(report.tiles.filter((entry) => entry.rung === 'full')).toHaveLength(MAX_FULL_TILES);
    expect(report.tiles.filter((entry) => entry.rung === 'proxy')).toHaveLength(6);
    expect(renderBudget(report)).toMatch(/^\d+ \/ 600 MP\/s$/);
  });

  it('give full resolution to the three most recently scrubbed', () => {
    const report = allocate(nine());
    const full = report.tiles.filter((entry) => entry.rung === 'full').map((entry) => entry.id);
    expect(full.sort()).toEqual(['cam-0', 'cam-1', 'cam-2']);
  });

  it('demote the least recently scrubbed when a fourth asks for full, and name it', () => {
    const report = allocate(nine(), { requestFull: 'cam-7' });
    const demotedNames = report.demoted.map((entry) => entry.name);
    expect(demotedNames).toContain('observation.images.cam_2');
    expect(report.demoted).toHaveLength(1);
    expect(report.demoted[0]?.to).toBe('proxy');
    expect(report.tiles.find((entry) => entry.id === 'cam-7')?.rung).toBe('full');
    expect(report.tiles.filter((entry) => entry.rung === 'full')).toHaveLength(MAX_FULL_TILES);
    expect(report.usedMpPerSecond).toBeLessThanOrEqual(BUDGET_MP_PER_SECOND);
  });

  it('keep the demoted tile allocated on the wall rather than dropping it', () => {
    const report = allocate(nine(), { requestFull: 'cam-7' });
    expect(report.tiles).toHaveLength(9);
    expect(report.refused).toHaveLength(0);
  });
});

describe('when the pixels run out', () => {
  it('demotes the rest of a 4K wall to proxies and thumbnails inside the budget', () => {
    const wall = Array.from({ length: 9 }, (_, index) =>
      tile(index, { width: 3840, height: 2160, fps: 60 }),
    );
    const report = allocate(wall);
    expect(report.usedMpPerSecond).toBeLessThanOrEqual(BUDGET_MP_PER_SECOND);
    expect(report.tiles.filter((entry) => entry.rung === 'full').length).toBeLessThanOrEqual(1);
    expect(report.tiles.length + report.refused.length).toBe(9);
  });

  it('demotes by budget pressure alone, with a sentence and nobody having asked for full size', () => {
    const wall = Array.from({ length: 9 }, (_, index) =>
      tile(index, { width: 3840, height: 2160, fps: 60 }),
    );
    const report = allocate(wall);
    expect(report.demoted.length).toBeGreaterThan(0);
    for (const entry of report.demoted) {
      expect(entry.name).toMatch(/^observation\.images\.cam_/);
      expect(entry.reason.length).toBeGreaterThan(20);
      expect(entry.reason).not.toMatch(/opened at full size|was opened/);
    }
    expect(report.usedMpPerSecond).toBeLessThanOrEqual(BUDGET_MP_PER_SECOND);
  });

  it('refuses by name rather than rendering a tile black', () => {
    const wall = Array.from({ length: 16 }, (_, index) =>
      tile(index, { width: 7680, height: 4320, fps: 120 }),
    );
    const report = allocate(wall, { budget: 0.05 });
    expect(report.refused.length).toBeGreaterThan(0);
    for (const refusal of report.refused) {
      expect(refusal.name).toMatch(/^observation\.images\.cam_/);
      expect(refusal.reason.length).toBeGreaterThan(10);
    }
    expect(report.usedMpPerSecond).toBeLessThanOrEqual(0.05);
  });

  it('always reports what it did with every tile', () => {
    const wall = Array.from({ length: 12 }, (_, index) => tile(index, { fps: 60 }));
    const report = allocate(wall);
    const accounted = report.tiles.length + report.refused.length;
    expect(accounted).toBe(wall.length);
    expect(report.headroomMpPerSecond).toBeCloseTo(
      report.budgetMpPerSecond - report.usedMpPerSecond,
      6,
    );
  });
});
