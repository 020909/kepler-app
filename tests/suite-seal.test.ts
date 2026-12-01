// @vitest-environment node
/**
 * The suite seal: the identity a comparison needs, fixed on the suite.
 *
 * A suite can exist without a seal (old records), but it cannot gate a comparison; the absence is
 * a sentence, not a false. Sealing returns a new object, so a caller holding the old suite cannot
 * be surprised by a field that appeared under it.
 */
import { describe, expect, it } from 'vitest';
import { sealAbsence, sealSuite, type TaskSuite } from '../src/shared/suite.ts';

const suite: TaskSuite = {
  version: 1, id: 'suite-a', suiteVersion: 'v1', name: 'A', referenceSetRoot: '/sets/a',
  tasks: [{ episode: 0, initial: 'i0', task: null }], policies: [], createdAt: '2026-12-01T00:00:00Z',
};

describe('the suite seal', () => {
  it('is absent on an unsealed suite and present after sealing', () => {
    expect(sealAbsence(suite)).toContain('no seal');
    const sealed = sealSuite(suite, {
      engine: 'mujoco', engineVersion: '3.4.0', predicate: 'predicate-hash', seeds: [0, 1, 2], worldHash: 'world-hash', rig: 'bench-1', sealedAt: '2026-12-01T00:01:00Z',
    });
    expect(sealAbsence(sealed)).toBeNull();
    expect(sealed.seal?.seeds).toEqual([0, 1, 2]);
    expect(suite.seal).toBeUndefined();
  });

  it('refuses a seal with no seeds or no predicate hash', () => {
    const noSeeds = sealSuite(suite, { engine: 'mujoco', engineVersion: '3.4.0', predicate: 'p', seeds: [], worldHash: 'w', rig: null, sealedAt: 'x' });
    expect(sealAbsence(noSeeds)).toContain('no seeds');
    const noPredicate = sealSuite(suite, { engine: 'mujoco', engineVersion: '3.4.0', predicate: '', seeds: [0], worldHash: 'w', rig: null, sealedAt: 'x' });
    expect(sealAbsence(noPredicate)).toContain('no predicate');
  });
});
