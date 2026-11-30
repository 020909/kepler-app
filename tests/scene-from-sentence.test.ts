import { describe, expect, it } from 'vitest';
import {
  assumptionsLine,
  fitWarnings,
  planFromSentence,
  resolveAssumptions,
  stableJson,
  validatePlan,
  type SceneObject,
  type ScenePlan,
} from '../src/shared/scene.ts';
import { compileScene, cupParts, resolvedBodies, sceneSuccess } from '../src/shared/scene-compile.ts';
import { SO101_JOINTS, SO101_PROXIES } from '../src/renderer/src/stations/spatial/so101.ts';
import { backendPins } from '../src/shared/environment.ts';

const SENTENCE = 'a table, a drawer and a red cup. pick up the red cup and put it in the drawer.';

function planOf(sentence = SENTENCE): ScenePlan {
  const reading = planFromSentence(sentence);
  if (reading.plan === null) throw new Error(`the sentence was refused: ${reading.refusal?.sentence}`);
  return reading.plan;
}

const ARM = { joints: SO101_JOINTS, proxies: SO101_PROXIES, base: planOf().robot.base };

describe('a sentence, resolved to a plan', () => {
  it('builds the objects the sentence names, and says which ones it found', () => {
    const reading = planFromSentence('a table, a drawer and a red cup');
    expect(reading.refusal).toBeNull();
    expect(reading.found).toEqual(['table', 'drawer', 'red cup']);
    expect(reading.plan?.objects.map((object) => object.id)).toEqual(['table', 'drawer', 'cup']);
  });

  it('reads the task clause as the scene’s own success predicate', () => {
    const plan = planOf();
    expect(plan.task?.success).toEqual({ kind: 'inside', object: 'drawer', andGripperOpen: true });
  });

  it('refuses a sentence naming nothing it can build, and says what it knows', () => {
    const reading = planFromSentence('a rocket and a satellite');
    expect(reading.plan).toBeNull();
    expect(reading.refusal?.code).toBe('unknown-noun');
    expect(reading.refusal?.sentence).toContain('I know a table, a drawer, a cup, a cube and a tray');
  });

  it('refuses a task that puts something in an object that is not a container', () => {
    const reading = planFromSentence('a table and a cube. pick up the cube and put it in the cube.');
    expect(reading.plan).toBeNull();
    expect(reading.refusal?.code).toBe('not-a-container');
  });

  it('leaves a scene sentence without a task as a scene, not a demonstration', () => {
    const plan = planOf('a table, a drawer and a red cup');
    expect(plan.task).toBeNull();
    expect(sceneSuccess(plan, { object: [0, 0, 0], slides: {}, gripperOpen: true })).toBeNull();
  });
});

describe('the assumption list', () => {
  it('resolves every assumed number against the object it belongs to', () => {
    const assumed = resolveAssumptions(planOf());
    expect(assumed.length).toBeGreaterThanOrEqual(3);
    for (const assumption of assumed) {
      expect(Number.isFinite(assumption.value)).toBe(true);
      expect(assumption.unit).not.toBe('unitless');
      expect(assumption.because.length).toBeGreaterThan(20);
    }
    const radius = assumed.find((assumption) => assumption.at === 'cup.radius');
    expect(radius?.value).toBeCloseTo(0.022, 6);
    expect(radius?.unit).toBe('m');
  });

  it('prints the count first and the numbers behind it, so three assumptions cannot hide', () => {
    const line = assumptionsLine(resolveAssumptions(planOf()));
    expect(line).toMatch(/^eight assumed numbers are in this scene: /);
    expect(line).toContain('cup radius 0.022 m');
    expect(line).toContain('cup mass 0.120 kg');
    expect(line).toContain('jaw opening 0.050 m');
    expect(line).not.toContain('and 5 more');
  });

  it('refuses a plan whose assumption names a field that is not there', () => {
    const plan = planOf();
    const broken: ScenePlan = {
      ...plan,
      assumed: [...plan.assumed, { object: 'cup', field: 'depth', what: 'cup depth', because: 'nobody measured it' }],
    };
    const refusal = validatePlan(broken);
    expect(refusal?.code).toBe('unresolved-assumption');
    expect(refusal?.sentence).toContain('could never be printed');
  });

  it('refuses a cup with no wall, which would be a solid the fitability check cannot see', () => {
    const plan = planOf();
    const objects = plan.objects.map((object): SceneObject =>
      object.id === 'cup' ? { ...object, wall: 0 } : object,
    );
    expect(validatePlan({ ...plan, objects })?.sentence).toContain('is a vessel with no wall thickness');
  });
});

describe('the cup is a vessel, not a plug', () => {
  const parts = cupParts(0.022, 0.06, 0.004, [0.8, 0.06, 0.05, 1], 0.12);

  /** Whether a point is inside a part, with the part's own rotation about z undone first. */
  function covers(geom: (typeof parts.geoms)[number], point: [number, number, number]): boolean {
    const angle = geom.axisangle?.angle ?? 0;
    const cos = Math.cos(-angle);
    const sin = Math.sin(-angle);
    const dx = point[0] - (geom.pos?.[0] ?? 0);
    const dy = point[1] - (geom.pos?.[1] ?? 0);
    const dz = point[2] - (geom.pos?.[2] ?? 0);
    if (geom.type === 'cylinder') {
      const [radius, halfHeight] = geom.size ?? [0, 0];
      return Math.hypot(dx, dy) <= (radius ?? 0) && Math.abs(dz) <= (halfHeight ?? 0);
    }
    const [halfX, halfY, halfZ] = geom.size ?? [0, 0, 0];
    return Math.abs(dx * cos - dy * sin) <= (halfX ?? 0) && Math.abs(dx * sin + dy * cos) <= (halfY ?? 0) && Math.abs(dz) <= (halfZ ?? 0);
  }

  it('is a floor and a ring of wall segments, with the mouth open', () => {
    expect(parts.geoms.filter((geom) => geom.name.startsWith('cup_wall_'))).toHaveLength(12);
    expect(parts.geoms[0]?.type).toBe('cylinder');
    // A point on the axis a millimetre below the rim is inside the cup, not inside a lid.
    expect(parts.geoms.some((geom) => covers(geom, [0, 0, 0.029]))).toBe(false);
    // The same axis point at the bottom is the floor, which is a real surface.
    expect(parts.geoms.some((geom) => covers(geom, [0, 0, -0.028]))).toBe(true);
    // And the wall is a wall: its inside radius is the radius minus the wall.
    expect(parts.interior.half[0]).toBeCloseTo(0.018, 6);
    expect(parts.interior.half[2]).toBeCloseTo(0.028, 6);
  });

  it('divides the assumed mass across the parts rather than giving each one all of it', () => {
    const total = parts.geoms.reduce((sum, geom) => sum + geom.mass, 0);
    expect(total).toBeCloseTo(0.12, 9);
  });
});

describe('the scene as MJCF', () => {
  const plan = planOf();
  const compiled = compileScene(plan, ARM);

  it('writes a MuJoCo model with the arm, the drawer’s slide joint and every assumed number', () => {
    expect(compiled.xml.startsWith('<mujoco model="kepler-scene">')).toBe(true);
    expect(compiled.xml).toContain('<joint name="drawer_slide" type="slide" axis="0 1 0" range="0 0.08"/>');
    expect(compiled.xml).toContain('<joint name="shoulder_pan" type="hinge" axis="0 0 1" range="-1.91986 1.91986"');
    expect(compiled.xml).toContain('assumed: cup radius 0.0220 m');
    expect(compiled.xml.match(/<geom name="cup_wall_\d\d"/g)).toHaveLength(12);
    expect(compiled.xml.match(/<geom name="cup_base"/g)).toHaveLength(1);
  });

  it('puts the drawer in the table’s frame, not the world’s, so a child body is a child', () => {
    const drawer = resolvedBodies(plan).find((body) => body.id === 'drawer');
    const table = plan.objects.find((object) => object.id === 'table');
    expect(drawer?.pos[2]).toBeCloseTo((table?.at[2] ?? 0) + 0.07, 6);
    expect(compiled.xml).toContain(`<body name="drawer" pos="0.1 0.06 0.07">`);
  });

  it('warns, with both numbers, about a cup the jaw cannot hold — the research’s own 40 mm example', () => {
    const wide: ScenePlan = {
      ...plan,
      objects: plan.objects.map((object) => (object.id === 'cup' ? { ...object, radius: 0.04 } : object)),
    };
    const warnings = fitWarnings(wide);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.sentence).toBe('cup is 80 mm across and this gripper opens 50 mm, so it will not fit');
  });

  it('says nothing about fit for the cup it does build', () => {
    expect(fitWarnings(plan)).toHaveLength(0);
  });

  it('is deterministic: the same plan is the same bytes, whatever order the keys were typed in', () => {
    expect(compileScene(planOf(), ARM).xml).toBe(compiled.xml);
    expect(stableJson({ b: 1, a: 2 })).toBe('{"a":2,"b":1}');
    expect(stableJson(plan)).toBe(stableJson(JSON.parse(JSON.stringify(plan)) as ScenePlan));
  });
});

describe('the success predicate reads the joint', () => {
  const plan = planOf();

  it('counts a cup on the container’s floor, at either end of its slide, as placed', () => {
    for (const slide of [0, 0.04, 0.08]) {
      expect(sceneSuccess(plan, { object: [0.1, 0.06 + slide, 0.804], slides: { drawer: slide }, gripperOpen: true })).toBe(true);
    }
  });

  it('refuses a cup a centimetre off the container, and a closed gripper', () => {
    expect(sceneSuccess(plan, { object: [0.2, 0.14, 0.804], slides: { drawer: 0 }, gripperOpen: true })).toBe(false);
    expect(sceneSuccess(plan, { object: [0.1, 0.06, 0.804], slides: { drawer: 0 }, gripperOpen: false })).toBe(false);
  });
});

describe('the simulator pin is per platform', () => {
  it('pins 3.4.0 on the Intel Mac this build was measured on, and 4.0.1 where a wheel exists', () => {
    expect(backendPins('darwin-x64')).toEqual([{ name: 'mujoco', version: '==3.4.0' }]);
    expect(backendPins('linux-x64')).toEqual([{ name: 'mujoco', version: '==4.0.1' }]);
  });

  it('refuses a platform nobody measured rather than guessing a version for it', () => {
    expect(() => backendPins('win32-x64')).toThrow(/no simulator pin for win32-x64/);
  });
});
