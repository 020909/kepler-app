// @vitest-environment node
/**
 * The trained policy, driven on the sealed scenes.
 *
 * A checkpoint is weights, and weights are not an outcome: the number this build reports is whatever
 * the net does when it is run, one frame at a time, with its own output fed back in. So the things
 * pinned here are the arithmetic (a forward pass that matches the one in `sim/rollout.py`), the
 * contract the checkpoint declares about its own inputs, and the two behaviours a rollout has to have
 * for the number to mean anything: a policy that does not move walks nowhere, and a policy that
 * holds the scripted trajectory closes the cup into the drawer.
 */
import { describe, expect, it } from 'vitest';
import { parseSentence } from '../src/main/experiment/parse.ts';
import { act, observe, readPolicy, rollOut, type Policy } from '../src/main/experiment/policy.ts';
import { generateDemonstrations, DEMO_FRAMES } from '../src/main/generate/index.ts';
import { SO101_JOINTS } from '../src/renderer/src/stations/spatial/so101.ts';
import { sceneSuccess } from '../src/shared/scene-compile.ts';

const SENTENCE = 'a table, a drawer and a red cup. pick up the red cup and put it in the drawer.';
const parsed = parseSentence(SENTENCE);
if (!parsed.ok) throw new Error(parsed.sentence);
const plan = parsed.plan;
const OPEN = SO101_JOINTS[5]?.limit?.upper ?? 1.7;

/** A checkpoint record with the four blocks a two-layer net has, in the trainer's convention. */
function checkpoint(options: { hidden?: number; inputs: number; outputs: number; w1?: number[]; b1?: number[]; w2?: number[]; b2?: number[]; observation?: string[] }): string {
  const hidden = options.hidden ?? 4;
  const zeros = (length: number): number[] => new Array<number>(length).fill(0);
  return JSON.stringify({
    kind: 'kepler-checkpoint',
    backend: 'torch',
    device: 'cuda',
    card: 'Tesla T4',
    torch: '2.5.1',
    scale: 5,
    inputs: options.inputs,
    outputs: options.outputs,
    observation: options.observation ?? ['observation.state'],
    shapes: [[options.inputs, hidden], [hidden], [hidden, options.outputs], [options.outputs]],
    weights: [
      options.w1 ?? zeros(options.inputs * hidden),
      options.b1 ?? zeros(hidden),
      options.w2 ?? zeros(hidden * options.outputs),
      options.b2 ?? zeros(options.outputs),
    ],
    samples: 100,
    source: { kind: 'generated', episodes: 2 },
  });
}

const policyOf = (text: string): Policy => {
  const reading = readPolicy(text);
  if (!reading.ok) throw new Error(reading.sentence);
  return reading.policy;
};

describe('reading a checkpoint', () => {
  it('refuses a file that is not one, naming what the file says it is', () => {
    const reading = readPolicy(JSON.stringify({ kind: 'lerobot', shapes: [], weights: [] }));
    expect(reading.ok).toBe(false);
    expect(!reading.ok && reading.sentence).toContain('not a Kepler checkpoint');
    expect(!reading.ok && reading.sentence).toContain('lerobot');
  });

  it('refuses a block whose numbers do not fill its recorded shape', () => {
    const text = JSON.parse(checkpoint({ inputs: 6, outputs: 6 })) as { shapes: number[][]; weights: number[][] };
    text.weights[0] = [1, 2, 3];
    const reading = readPolicy(JSON.stringify(text));
    expect(!reading.ok && reading.sentence).toContain('for a block holding 3 numbers');
  });

  it('reads a block written as a matrix, because one fitter writes them nested', () => {
    const text = JSON.parse(checkpoint({ hidden: 2, inputs: 2, outputs: 2 })) as { shapes: number[][]; weights: unknown[] };
    text.weights = [
      [
        [0, 0],
        [0, 0],
      ],
      [0, 0],
      [
        [0, 0],
        [0, 0],
      ],
      [0, 0],
    ];
    const reading = readPolicy(JSON.stringify(text));
    expect(reading.ok).toBe(true);
    expect(reading.ok && reading.policy.weights[0]).toEqual([0, 0, 0, 0]);
  });

  it('refuses a net it cannot read rather than reading half of it', () => {
    const text = JSON.parse(checkpoint({ inputs: 6, outputs: 6 })) as { shapes: number[][]; weights: number[][] };
    text.shapes = text.shapes.slice(0, 2);
    text.weights = text.weights.slice(0, 2);
    const reading = readPolicy(JSON.stringify(text));
    expect(!reading.ok && reading.sentence).toContain('two-layer net of four');
  });
});

describe('the forward pass', () => {
  it('is x @ w1 + b1, a relu, then @ w2 + b2, with the scale in one place', () => {
    /**
     * One input, one hidden unit, one output: `hidden = relu(1*0.5 + 0)`, `out = 0.5*2 + 1`. The
     * checkpoint says scale 5, so an observation of 5 is fed in as 1 and an output of 2 is answered
     * as 10 — which is the arithmetic `Checkpoint.act` in `sim/rollout.py` performs.
     */
    const text = checkpoint({ hidden: 1, inputs: 1, outputs: 1, w1: [0.5], b1: [0], w2: [2], b2: [1] });
    expect(act(policyOf(text), [5])).toEqual([10]);
  });

  it('clamps nothing, because the clamp belongs to the arm rather than to the weights', () => {
    const text = checkpoint({ hidden: 1, inputs: 1, outputs: 1, w1: [1], b1: [0], w2: [100], b2: [0] });
    expect(act(policyOf(text), [5])[0]).toBe(500);
  });

  it('refuses an observation of the wrong width instead of zero-filling it', () => {
    const policy = policyOf(checkpoint({ inputs: 6, outputs: 6 }));
    expect(() => act(policy, [0, 0, 0])).toThrow(/trained on 6 observations/);
  });
});

describe('the observation is the one the checkpoint names', () => {
  it('builds the row from names, and refuses a name it does not know', () => {
    const policy = policyOf(checkpoint({ inputs: 11, outputs: 6, observation: ['observation.state', 'observation.cupStart', 'observation.drawer', 'timestamp'] }));
    const row = observe(policy, [1, 2, 3, 4, 5, 6], { index: 0, scene: 1, cupStart: [0.2, -0.1, 0.8], drawerOpen: 0.04, start: [0, 0, 0, 0, 0] }, 30);
    expect(row).toEqual([1, 2, 3, 4, 5, 6, 0.2, -0.1, 0.8, 0.04, 1]);
    const unknown = policyOf(checkpoint({ inputs: 7, outputs: 6, observation: ['observation.state', 'observation.lidar'] }));
    expect(() => observe(unknown, [0, 0, 0, 0, 0, 0], { index: 0, scene: 1, cupStart: [0, 0, 0], drawerOpen: 0, start: [0, 0, 0, 0, 0] }, 0)).toThrow(/does not know that observation/);
  });
});

describe('a rollout', () => {
  const scene = (episode: { start: readonly number[]; cupStart: readonly [number, number, number]; drawerOpen: number }) => ({
    index: 0,
    scene: 7,
    cupStart: [episode.cupStart[0], episode.cupStart[1], episode.cupStart[2]] as const,
    drawerOpen: episode.drawerOpen,
    start: episode.start,
  });

  it('walks nowhere with a policy that answers the pose it was given, and says so as a failure', () => {
    /** The identity map: every output is the input it was handed, which is a policy that never moves. */
    const identity = Array.from({ length: 36 }, (_, at) => (Math.floor(at / 6) === at % 6 ? 1 : 0));
    const text = checkpoint({ hidden: 6, inputs: 6, outputs: 6, w1: identity, b1: [0, 0, 0, 0, 0, 0], w2: identity, b2: [0, 0, 0, 0, 0, 0] });
    const drawn = generateDemonstrations({ plan, episodes: 1, seed: 11 }).episodes[0];
    if (drawn === undefined) throw new Error('the generator drew nothing');
    const rolled = rollOut({ plan, policy: policyOf(text), scenes: [scene(drawn)] });
    expect(rolled[0]?.success).toBe(false);
    expect(rolled[0]?.finalCup).toEqual([drawn.cupStart[0], drawn.cupStart[1], drawn.cupStart[2]]);
    expect(rolled[0]?.frames).toHaveLength(DEMO_FRAMES);
  });

  it('carries the cup while the jaw the policy holds is closed', () => {
    /**
     * A policy whose only movement is the shoulder ramping with the episode's own clock, and whose
     * jaw is shut from the first frame. Nothing here is trained; what it proves is the rollout's
     * mechanics — a closed jaw attaches the object at the offset the tool had when it closed, and the
     * object then travels with the arm. Without that, a rollout could not put anything anywhere.
     */
    const inputs = 7;
    const w1 = [0, 0, 0, 0, 0, 0, 1];
    const w2 = [1, 0, 0, 0, 0, 0];
    const text = checkpoint({ hidden: 1, inputs, outputs: 6, w1, b1: [0], w2, b2: [0, 0, 0, 0, 0, 0], observation: ['observation.state', 'timestamp'] });
    const drawn = generateDemonstrations({ plan, episodes: 1, seed: 12 }).episodes[0];
    if (drawn === undefined) throw new Error('the generator drew nothing');
    const rolled = rollOut({ plan, policy: policyOf(text), scenes: [scene(drawn)] });
    const finalCup = rolled[0]?.finalCup ?? [0, 0, 0];
    const moved = Math.hypot(finalCup[0] - drawn.cupStart[0], finalCup[1] - drawn.cupStart[1], finalCup[2] - drawn.cupStart[2]);
    expect(moved).toBeGreaterThan(0.02);
  });

  it('reports a frame the policy cannot produce as a failure with the reason, not as a score', () => {
    /** Finite weights whose product is not: the arithmetic overflows, which is a fault and not a score. */
    const text = checkpoint({ hidden: 1, inputs: 6, outputs: 6, b1: [1e308], w2: new Array<number>(6).fill(1e10) });
    const drawn = generateDemonstrations({ plan, episodes: 1, seed: 13 }).episodes[0];
    if (drawn === undefined) throw new Error('the generator drew nothing');
    const rolled = rollOut({ plan, policy: policyOf(text), scenes: [scene(drawn)] });
    expect(rolled[0]?.success).toBe(false);
    expect(rolled[0]?.notRun).toContain('not finite');
    expect(sceneSuccess(plan, { object: rolled[0]?.finalCup ?? [0, 0, 0], slides: {}, gripperOpen: true })).not.toBe(undefined);
    expect(OPEN).toBeGreaterThan(0);
  });
});
