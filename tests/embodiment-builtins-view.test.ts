// @vitest-environment node
/**
 * The panel's data, from the pinned cache.
 *
 * The cache is not in a fresh checkout, so this skips there; `pnpm conformance` is the lane that
 * guarantees it, and the same function is exercised by the panel test with a fixed view.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { builtinModelsView } from '../src/main/embodiment/builtins-view.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const CACHE = path.join(ROOT, '.cache', 'conformance', 'mujoco-menagerie');
const available = existsSync(CACHE);

describe('the published models view', () => {
  it.skipIf(!available)('lists the four with their counts and unknowns', () => {
    const view = builtinModelsView(CACHE);
    expect(view.models.map((model) => model.id)).toEqual(['panda', 'g1', 'stretch', 'crazyflie']);
    expect(view.models.map((model) => [model.kind, model.links, model.joints, model.channels])).toEqual([
      ['arm', 12, 11, 8],
      ['humanoid', 31, 30, 29],
      ['mobile-base', 27, 28, 8],
      ['drone', 2, 1, 4],
    ]);
    expect(view.models[0]?.unsupported.every((unknown) => unknown.line !== null)).toBe(true);
    expect(view.sentence).toContain('4 published models');
  });

  it('names the root instead of pretending the cache is there', () => {
    const view = builtinModelsView(path.join(ROOT, 'no-such-cache'));
    expect(view.models).toEqual([]);
    expect(view.sentence).toContain('No published models at');
  });
});
