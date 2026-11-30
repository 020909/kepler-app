import { describe, expect, it } from 'vitest';
import { toolPoint } from '../src/renderer/src/stations/spatial/kinematics.ts';
import { solveIk, stretchedPose } from '../src/shared/inverse-kinematics.ts';
import {
  checkReachability,
  metres,
  type ReachabilityReading,
  type Scene,
} from '../src/shared/reachability.ts';
import { SO101_ARM } from '../src/main/spatial/index.ts';

/**
 * The scene the proof runs on, in the arm's own base frame: a table with four cups on it and three
 * drawers under it. Every coordinate is a person's choice; every number in a sentence is computed
 * from these, so a sentence that stops matching its scene is a test that fails rather than a page
 * that drifts.
 *
 * The edge cup is the one cup whose position is derived: it sits a millimetre inside the reach along
 * the direction the arm is longest in, which is the only honest way to construct the singularity
 * case — a hand-picked coordinate would stop being at the edge the day a joint table was corrected.
 */
const STRETCHED = stretchedPose(SO101_ARM);
const TIP = toolPoint(STRETCHED.pose);
const AWAY = Math.hypot(...TIP);
const EDGE: [number, number, number] = [
  (TIP[0] / AWAY) * (STRETCHED.reach - 0.0008),
  (TIP[1] / AWAY) * (STRETCHED.reach - 0.0008),
  (TIP[2] / AWAY) * (STRETCHED.reach - 0.0008),
];

const SCENE: Scene = {
  objects: [
    { id: 'cup-red', name: 'the red cup', at: [0.18, 0.06, 0.02], across: 0.042 },
    { id: 'cup-wide', name: 'the wide cup', at: [0.16, -0.05, 0.02], across: 0.08 },
    { id: 'cup-snug', name: 'the snug cup', at: [0.2, 0.04, 0.02], across: 0.048 },
    { id: 'cup-far', name: 'the far cup', at: [0.6, 0, 0.02], across: 0.042 },
    { id: 'cup-inside', name: 'the inside cup', at: [0.42, 0, 0.02], across: 0.042 },
    { id: 'cup-edge', name: 'the edge cup', at: EDGE, across: 0.04 },
  ],
  drawers: [
    { id: 'drawer-top', name: 'the top drawer', at: [0.18, 0.04, 0.1], opens: [-1, 0], travel: 0.3 },
    { id: 'drawer-side', name: 'the side drawer', at: [0.18, 0.12, 0.1], opens: [-1, 0], travel: 0.12 },
    { id: 'drawer-far', name: 'the far drawer', at: [0.3, 0.16, 0.1], opens: [1, 0], travel: 0.3 },
  ],
};

const OPENING = metres(SO101_ARM.opening);
const REACH = metres(SO101_ARM.reach);
const ask = (object: string): ReachabilityReading =>
  checkReachability({ scene: SCENE, ask: { kind: 'pick', object } }, SO101_ARM);
const pull = (drawer: string): ReachabilityReading =>
  checkReachability({ scene: SCENE, ask: { kind: 'open', drawer } }, SO101_ARM);

describe('the reachability refusal', () => {
  it('answers a cup the jaws can take with the two numbers that say so', () => {
    const reading = ask('the red cup');
    expect(reading.verdict).toBe('possible');
    expect(reading.code).toBe('graspable');
    expect(reading.sentence).toBe(
      `possible \u00b7 the gripper opens ${OPENING} and the red cup is ${metres(0.042)} across, ${metres(Math.hypot(0.18, 0.06, 0.02))} from the base of a ${REACH} reach`,
    );
    expect(reading.singular).toBe(false);
  });

  it('refuses a cup wider than the jaws, with the brief\u2019s own sentence', () => {
    const reading = ask('the wide cup');
    expect(reading.verdict).toBe('impossible');
    expect(reading.code).toBe('too-wide');
    expect(reading.sentence).toBe(`impossible \u00b7 the gripper opens ${OPENING} and the wide cup is ${metres(0.08)} across`);
    expect(reading.pose).toBeNull();
  });

  it('refuses a cup that fits the jaws but leaves no room to grasp', () => {
    const reading = ask('the snug cup');
    const room = SO101_ARM.opening - 0.048;
    expect(reading.verdict).toBe('impossible');
    expect(reading.code).toBe('too-wide');
    expect(reading.sentence).toBe(
      `impossible \u00b7 the gripper opens ${OPENING} and the snug cup is ${metres(0.048)} across, leaving ${metres(room)} where a grasp needs ${metres(SO101_ARM.clearance)}`,
    );
  });

  it('refuses a cup past the reach, saying how far short the arm is', () => {
    const reading = ask('the far cup');
    const away = Math.hypot(0.6, 0, 0.02);
    expect(reading.verdict).toBe('impossible');
    expect(reading.code).toBe('out-of-reach');
    expect(reading.sentence).toBe(
      `impossible \u00b7 the far cup is ${metres(away)} from the base and the arm reaches ${REACH}, so nothing it can do gets within ${metres(away - SO101_ARM.reach)} of it`,
    );
    // The sentence's bound is one the solver cannot beat either.
    const tried = solveIk({ position: [0.6, 0, 0.02] }, SO101_ARM);
    expect(tried.closest).toBeGreaterThanOrEqual(away - SO101_ARM.reach - 1e-6);
  });

  it('refuses a cup inside the reach that no pose can get to, with the distance it fell short', () => {
    // The sphere of radius `reach` is not the workspace: the arm is longest on a diagonal, so a cup
    // 0.42 m out along the table is inside every distance bound and still has no pose.
    const reading = ask('the inside cup');
    const tried = solveIk({ position: [0.42, 0, 0.02] }, SO101_ARM);
    expect(reading.verdict).toBe('impossible');
    expect(reading.code).toBe('no-pose');
    expect(reading.sentence).toBe(
      `impossible \u00b7 the inside cup is ${metres(Math.hypot(0.42, 0, 0.02))} from the base, inside the ${REACH} reach, and the closest pose any seed found still leaves it ${metres(tried.closest)} short`,
    );
    expect(tried.closest).toBeGreaterThan(0);
  });

  it('answers a cup at the edge of the reach as possible and singular, not as a grasp', () => {
    const reading = ask('the edge cup');
    expect(reading.verdict).toBe('possible');
    expect(reading.code).toBe('singular');
    expect(reading.singular).toBe(true);
    expect(reading.sentence).toContain('only at a singularity');
    expect(reading.sentence).toContain(REACH);
    expect(reading.pose).not.toBeNull();
    // The pose it hands back is a pose that reaches the cup, within the millimetre a solve promises.
    const landed = toolPoint(reading.pose ?? []);
    expect(Math.hypot(landed[0] - EDGE[0], landed[1] - EDGE[1], landed[2] - EDGE[2])).toBeLessThanOrEqual(0.001);
  });

  it('refuses a drawer whose pull travels into the base it is bolted to', () => {
    const reading = pull('the top drawer');
    expect(reading.verdict).toBe('impossible');
    expect(reading.code).toBe('drawer-into-base');
    expect(reading.sentence).toBe(
      `impossible \u00b7 the top drawer pulls ${metres(0.3)} toward the base, and its handle passes ${metres(0.04)} from the base's column, which is ${metres(2 * SO101_ARM.column)} wide`,
    );
  });

  it('answers a drawer that opens within the reach, and refuses one that ends past it', () => {
    const side = pull('the side drawer');
    expect(side.verdict).toBe('possible');
    expect(side.code).toBe('drawer-reachable');
    expect(side.sentence).toBe(
      `possible \u00b7 the side drawer pulls ${metres(0.12)} toward the base and its handle ends ${metres(Math.hypot(0.18 - 0.12, 0.12))} from it, inside the ${REACH} reach`,
    );
    const far = pull('the far drawer');
    expect(far.verdict).toBe('impossible');
    expect(far.code).toBe('drawer-out-of-reach');
    expect(far.sentence).toBe(
      `impossible \u00b7 the far drawer pulls ${metres(0.3)} away from the base and its handle ends ${metres(Math.hypot(0.6, 0.16))} from it, past the ${REACH} reach`,
    );
  });

  it('answers five different questions with five sentences that are all different', () => {
    const readings = [ask('the red cup'), ask('the wide cup'), ask('the far cup'), ask('the edge cup'), pull('the top drawer')];
    const sentences = readings.map((reading) => reading.sentence);
    expect(new Set(sentences).size).toBe(sentences.length);
    expect(readings.map((reading) => reading.code)).toEqual([
      'graspable',
      'too-wide',
      'out-of-reach',
      'singular',
      'drawer-into-base',
    ]);
    for (const sentence of sentences) {
      // Every sentence names a number with a unit, which is the whole product claim of this check.
      expect(sentence).toMatch(/\d+\.\d+ m/);
      expect(sentence.startsWith('possible \u00b7') || sentence.startsWith('impossible \u00b7')).toBe(true);
    }
  });

  it('answers a task that names nothing in the scene without throwing', () => {
    const reading = ask('the blue cup');
    expect(reading.verdict).toBe('impossible');
    expect(reading.code).toBe('no-such-object');
    expect(reading.sentence).toBe(
      `impossible \u00b7 this scene holds no blue cup, only the red cup, the wide cup, the snug cup, the far cup, the inside cup, the edge cup`,
    );
    expect(reading.pose).toBeNull();
  });

  it('finds an object by its id and by any case of its name', () => {
    expect(ask('cup-red').sentence).toBe(ask('the red cup').sentence);
    expect(ask('RED CUP').sentence).toBe(ask('the red cup').sentence);
  });

  it('hands back a pose that puts the tool on the object it answered about', () => {
    const reading = ask('the red cup');
    const landed = toolPoint(reading.pose ?? []);
    expect(Math.hypot(landed[0] - 0.18, landed[1] - 0.06, landed[2] - 0.02)).toBeLessThanOrEqual(0.001);
  });

  it('answers the same scene and task twice with the same sentence', () => {
    const once = ask('the red cup');
    const again = ask('the red cup');
    expect(again).toEqual(once);
  });

  it('names the numbers it computed rather than typed', () => {
    // The opening and the reach are the model's, and the sentence prints them, so a corrected joint
    // table corrects every sentence that mentions it.
    expect(ask('the red cup').sentence).toContain(metres(SO101_ARM.opening));
    expect(ask('the red cup').sentence).toContain(metres(SO101_ARM.reach));
  });
});
