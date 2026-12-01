// @vitest-environment node
/**
 * The registry names the one embodiment this build has, and refuses to invent another.
 *
 * The default is explicit, a known id resolves to the same object the rest of the build uses, and
 * an unknown id returns null rather than falling back to the arm.
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_EMBODIMENT_ID,
  getEmbodiment,
  listEmbodiments,
} from '../src/shared/embodiment/registry.ts';
import { SO101_EMBODIMENT } from '../src/shared/embodiment/so101.ts';

describe('the embodiment registry', () => {
  it('names the SO-101 as the default and resolves it to the shared object', () => {
    expect(DEFAULT_EMBODIMENT_ID).toBe('so101');
    expect(getEmbodiment()).toBe(SO101_EMBODIMENT);
    expect(getEmbodiment('so101')).toBe(SO101_EMBODIMENT);
  });

  it('returns null for an id it does not know rather than quietly handing back the arm', () => {
    expect(getEmbodiment('so101-follower')).toBeNull();
    expect(getEmbodiment('')).toBeNull();
  });

  it('lists every known embodiment once, with the default among them', () => {
    const listed = listEmbodiments();
    expect(listed).toEqual([SO101_EMBODIMENT]);
    expect(Object.isFrozen(listed)).toBe(true);
    const ids = listed.map((embodiment) => embodiment.id);
    expect(ids).toContain(DEFAULT_EMBODIMENT_ID);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
