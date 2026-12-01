// @vitest-environment node
/**
 * The four domain vocabularies, each resolving without the desk.
 *
 * The failure this test is written against is a desk noun leaking into a drone scene. Each plan is
 * checked for its own robot, its own objects, and the absence of `table`, `cup`, `drawer` and `tray`
 * unless the vocabulary declared one.
 */
import { describe, expect, it } from 'vitest';
import { planFromSentence } from '../src/shared/scene.ts';
import { DRIVE_V1, FLAT_V1, HOVER_V1, STAND_V1 } from '../src/shared/embodiment/vocabularies.ts';

const DESK_NOUNS = ['cup', 'drawer', 'tray'];

describe('the domain vocabularies', () => {
  it('resolves a cube for the arm without the desk', () => {
    const reading = planFromSentence('pick up the cube', FLAT_V1);
    expect(reading.plan?.robot.ref).toBe('panda');
    expect(reading.plan?.objects.map((object) => object.id).sort()).toEqual(['table', 'cube'].sort());
    expect(reading.plan?.objects.some((object) => DESK_NOUNS.includes(object.id))).toBe(false);
  });

  it('resolves a floor and a marker for the humanoid', () => {
    const reading = planFromSentence('stand near the marker', STAND_V1);
    expect(reading.plan?.robot.ref).toBe('g1');
    expect(reading.plan?.objects.map((object) => object.id).sort()).toEqual(['floor', 'marker'].sort());
  });

  it('resolves a wall for the mobile base', () => {
    const reading = planFromSentence('drive to the wall', DRIVE_V1);
    expect(reading.plan?.robot.ref).toBe('stretch');
    expect(reading.plan?.objects.map((object) => object.id).sort()).toEqual(['floor', 'wall'].sort());
  });

  it('resolves a gate for the drone', () => {
    const reading = planFromSentence('hover through the gate', HOVER_V1);
    expect(reading.plan?.robot.ref).toBe('crazyflie');
    expect(reading.plan?.objects.map((object) => object.id).sort()).toEqual(['floor', 'gate'].sort());
  });

  it('refuses a noun the vocabulary does not have, naming what it does know', () => {
    const reading = planFromSentence('pick up the cup', HOVER_V1);
    expect(reading.plan).toBeNull();
    expect(reading.refusal?.sentence).toContain('floor');
  });
});