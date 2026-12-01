/**
 * The trained policy, read back and rolled out on the scenes the design sealed.
 *
 * A fine-tune that comes home as `checkpoint.json` is weights, and weights are not an outcome. The
 * only honest way to turn them into a number is to run them: this file applies the checkpoint's own
 * arithmetic — the same scale in and out of the network that `sim/rollout.py` applies — to a scene
 * from the held-out draw, step by step, and lets the scene's own success predicate judge the result.
 *
 * **It is a closed loop and it is a kinematic one.** The policy reads the pose it just produced and
 * predicts the next, so one bad frame propagates: nothing here re-feeds the scripted trajectory. The
 * object is carried when the policy's own jaw is closed and released when it opens, which is the
 * same rule the generator uses, moved from a frame window to a fact about the policy's output —
 * because a learned policy has no phase number to tell it when the cup is in its jaws.
 *
 * The clamp is the arm's, not the arena's. `sim/rollout.py` clamps a PushT action into the 512-pixel
 * arena because that is the environment it drives; a joint-space policy is clamped to the joint
 * table's own limits, and using the arena constant here would silently allow the shoulder to turn
 * 512 radians.
 */
import { clampPose, toolPoint } from '../../renderer/src/stations/spatial/kinematics.ts';
import { SO101_EMBODIMENT } from '../../shared/embodiment/so101.ts';
import type { ScenePlan, Triple } from '../../shared/scene.ts';
import { sceneSuccess } from '../../shared/scene-compile.ts';
import { DEMO_FRAMES, DEMO_FPS } from '../generate/index.ts';

/** The jaw's open limit, which is where a rollout starts and the threshold a close is read against. */
export const OPEN_JAW =
  SO101_EMBODIMENT.actionSpace.channels.find((channel) => channel.joint === 'gripper')?.bounds?.high ?? 1.7;

/** A checkpoint as the trainer wrote it, checked rather than trusted. */
export interface Policy {
  readonly scale: number;
  readonly inputs: number;
  readonly outputs: number;
  /**
   * What one observation row is, in order, as the trainer named it.
   *
   * A checkpoint that only recorded a width could not be driven by a reader that never saw the
   * trainer: seven numbers could be a pose and a time, a pose and a drawer, or something else again.
   * The names are the contract, and an unknown name is refused rather than guessed at.
   */
  readonly observation: readonly string[];
  readonly shapes: readonly (readonly number[])[];
  readonly weights: readonly (readonly number[])[];
  readonly backend: string;
  readonly device: string;
  /** The card the fit ran on, when the trainer could name one. */
  readonly card: string | null;
  /** The torch build, so a reader can tell which stack produced the weights. */
  readonly torch: string | null;
  /** What the fit read: a LeRobot dataset with its provenance, or a folder of takes. */
  readonly source: Readonly<Record<string, unknown>> | null;
  readonly samples: number | null;
}

export type PolicyReading = { readonly ok: true; readonly policy: Policy } | { readonly ok: false; readonly sentence: string };

/**
 * A checkpoint, or the sentence saying why it is not one.
 *
 * Every refusal names the file's own statement rather than a generic complaint: a checkpoint whose
 * blocks do not add up to its recorded shapes is a file that would otherwise produce plausible
 * numbers from misread weights, which is the failure `Checkpoint` in `sim/rollout.py` documents.
 */
export function readPolicy(text: string): PolicyReading {
  let record: Record<string, unknown>;
  try {
    record = JSON.parse(text) as Record<string, unknown>;
  } catch (error) {
    return { ok: false, sentence: `the checkpoint is not readable: ${error instanceof Error ? error.message : String(error)}` };
  }
  if (record['kind'] !== 'kepler-checkpoint') {
    return { ok: false, sentence: `the file is not a Kepler checkpoint: it says kind ${JSON.stringify(record['kind'])}` };
  }
  const shapes = record['shapes'];
  const weights = record['weights'];
  if (!Array.isArray(shapes) || !Array.isArray(weights) || shapes.length !== weights.length || shapes.length === 0) {
    return { ok: false, sentence: 'the checkpoint records shapes and weight blocks that cannot be paired' };
  }
  /**
   * A block's numbers, flattened.
   *
   * A torch fitter writes a block flat with its shape beside it; a numpy fitter wrote the matrix
   * itself, nested. Both are the same weights and `sim/rollout.py` already reads both, so this does
   * too rather than making one trainer's checkpoint the only kind the loop can evaluate.
   */
  const numbers = (value: unknown): number[] | null => {
    if (!Array.isArray(value)) return null;
    const flat: number[] = [];
    const walk = (node: unknown): boolean => {
      if (typeof node === 'number' && Number.isFinite(node)) {
        flat.push(node);
        return true;
      }
      if (Array.isArray(node)) return node.every(walk);
      return false;
    };
    return walk(value) ? flat : null;
  };
  const blockShapes: number[][] = [];
  const blocks: number[][] = [];
  for (let index = 0; index < shapes.length; index += 1) {
    const shape = numbers(shapes[index]);
    const block = numbers(weights[index]);
    if (shape === null || block === null) return { ok: false, sentence: `the checkpoint's block ${index} is not a list of numbers` };
    const expected = shape.reduce((product, side) => product * side, 1);
    if (expected !== block.length) {
      return { ok: false, sentence: `the checkpoint records shape [${shape.join(', ')}] for a block holding ${block.length} numbers` };
    }
    blockShapes.push(shape);
    blocks.push(block);
  }
  if (blocks.length !== 4) {
    return { ok: false, sentence: `the checkpoint holds ${blocks.length} weight blocks, and this loader reads a two-layer net of four` };
  }
  const scale = typeof record['scale'] === 'number' && record['scale'] > 0 ? record['scale'] : 1;
  const source = record['source'];
  return {
    ok: true,
    policy: {
      scale,
      inputs: typeof record['inputs'] === 'number' ? record['inputs'] : 0,
      observation:
        Array.isArray(record['observation']) && record['observation'].every((entry) => typeof entry === 'string')
          ? (record['observation'] as string[])
          : ['observation.state'],
      outputs: typeof record['outputs'] === 'number' ? record['outputs'] : 0,
      shapes: blockShapes,
      weights: blocks,
      backend: String(record['backend'] ?? 'unknown'),
      device: String(record['device'] ?? 'unknown'),
      card: typeof record['card'] === 'string' ? record['card'] : null,
      torch: typeof record['torch'] === 'string' ? record['torch'] : null,
      source: source !== null && typeof source === 'object' ? (source as Record<string, unknown>) : null,
      samples: typeof record['samples'] === 'number' ? record['samples'] : null,
    },
  };
}

/** `x @ w1 + b1`, ReLU, `@ w2 + b2`, with the scale applied in exactly one place. */
export function act(policy: Policy, observation: readonly number[]): number[] {
  if (observation.length !== policy.inputs) {
    throw new Error(`the checkpoint was trained on ${policy.inputs} observations and this rollout gives it ${observation.length}`);
  }
  const [w1, b1, w2, b2] = policy.weights as [number[], number[], number[], number[]];
  const s1 = policy.shapes[0] as number[];
  const s2 = policy.shapes[2] as number[];
  /* A torch `Linear` holds its matrix as [out, in] and the trainer transposes it, so a written block
     is [in, out]: the first shape is the input layer and the second is the output layer. */
  const inputWidth = (s1[0] as number) ?? 0;
  const hidden = (s1[1] as number) ?? 0;
  const outWidth = (s2[1] as number) ?? 0;
  const x = observation.map((value) => value / policy.scale);
  const h = new Array<number>(hidden).fill(0);
  for (let unit = 0; unit < hidden; unit += 1) {
    let sum = (b1[unit] as number) ?? 0;
    for (let at = 0; at < inputWidth; at += 1) sum += (x[at] as number) * ((w1[at * hidden + unit] as number) ?? 0);
    h[unit] = sum > 0 ? sum : 0;
  }
  const out = new Array<number>(outWidth).fill(0);
  for (let unit = 0; unit < outWidth; unit += 1) {
    let sum = (b2[unit] as number) ?? 0;
    for (let at = 0; at < hidden; at += 1) sum += (h[at] as number) * ((w2[at * outWidth + unit] as number) ?? 0);
    out[unit] = sum * policy.scale;
  }
  return out;
}

/** One held-out scene, as the policy needs it: where the cup is, how far the drawer is open, and where the arm starts. */
export interface PolicyScene {
  readonly index: number;
  readonly scene: number;
  readonly cupStart: readonly [number, number, number];
  readonly drawerOpen: number;
  readonly start: readonly number[];
}

/** One episode the policy drove, in the shape the evaluation's rows already have. */
export interface PolicyEpisode {
  readonly index: number;
  readonly scene: number;
  readonly success: boolean;
  readonly notRun: string | null;
  readonly cupStart: readonly [number, number, number];
  readonly finalCup: readonly [number, number, number];
  readonly drawerOpen: number;
  /** The ready pose this scene started from, carried so the row says which scene it is. */
  readonly start: readonly number[];
  /** The pose the policy ended on, which is what says what it was doing when the episode stopped. */
  readonly finalPose: readonly number[];
  readonly frames: readonly {
    readonly cup: readonly [number, number, number];
    readonly drawer: number;
    readonly state: readonly number[];
  }[] | null;
}

/**
 * One observation row, built from the names the trainer wrote.
 *
 * `observation.state` is the pose the policy is currently in, which is its own last output; a
 * checkpoint that names it is a policy whose own error is fed back, and a generated demonstration set
 * cannot teach one (see `sim/train.py`). `observation.start`, `observation.cupStart` and
 * `observation.drawer` are the scene, constant for the episode: a policy that cannot see where the cup
 * is or how far the drawer is open has no way to place anything in a scene it has not memorised.
 * `timestamp` is where in the episode the frame sits.
 */
export function observe(policy: Policy, pose: readonly number[], scene: PolicyScene, frame: number): number[] {
  const row: number[] = [];
  for (const name of policy.observation) {
    if (name === 'observation.state') row.push(...pose);
    else if (name === 'observation.start') row.push(...scene.start.slice(0, 5));
    else if (name === 'observation.cupStart') row.push(scene.cupStart[0], scene.cupStart[1], scene.cupStart[2]);
    else if (name === 'observation.drawer') row.push(scene.drawerOpen);
    else if (name === 'timestamp') row.push(frame / DEMO_FPS);
    else throw new Error(`the checkpoint was trained on "${name}", and this rollout does not know that observation`);
  }
  return row;
}

export interface RolloutOptions {
  readonly plan: ScenePlan;
  readonly policy: Policy;
  readonly scenes: readonly PolicyScene[];
  /** Frames per episode. Defaults to the generator's own length, so the two arms are one arm. */
  readonly frames?: number;
}

/**
 * The policy, driving every scene, once.
 *
 * A frame the policy cannot produce — a NaN, a width it was not trained for — ends that episode as a
 * failure with the reason rather than as a score, because an arithmetic fault is not a fact about the
 * policy's behaviour and must not be counted as one either way.
 */
export function rollOut(options: RolloutOptions): PolicyEpisode[] {
  const frames = options.frames ?? DEMO_FRAMES;
  const task = options.plan.task;
  const container = task === null ? null : task.success.object;
  const base = options.plan.robot.base;
  const episodes: PolicyEpisode[] = [];

  for (const scene of options.scenes) {
    const start: number[] = [...scene.start.slice(0, 5), OPEN_JAW];
    let pose: number[] = start;
    let cup: Triple = [scene.cupStart[0], scene.cupStart[1], scene.cupStart[2]];
    /** The tool-to-object offset taken at the frame the jaws closed, and dropped when they open. */
    let carry: Triple | null = null;
    const trail: { cup: readonly [number, number, number]; drawer: number; state: readonly number[] }[] = [];
    let fault: string | null = null;

    for (let frame = 0; frame < frames; frame += 1) {
      const observation = observe(options.policy, pose, scene, frame);
      let predicted: number[];
      try {
        predicted = act(options.policy, observation);
      } catch (error) {
        fault = error instanceof Error ? error.message : String(error);
        break;
      }
      if (predicted.some((value) => !Number.isFinite(value))) {
        fault = `the policy produced a value that is not finite at frame ${frame}`;
        break;
      }
      pose = clampPose(predicted);
      const jaw = pose[5] ?? 0;
      const closed = jaw <= OPEN_JAW * 0.5;
      if (closed) {
        const tip = toolPoint(pose);
        const at: Triple = [tip[0] + base[0], tip[1] + base[1], tip[2] + base[2]];
        if (carry === null) carry = [cup[0] - at[0], cup[1] - at[1], cup[2] - at[2]];
        cup = [at[0] + carry[0], at[1] + carry[1], at[2] + carry[2]];
      } else {
        carry = null;
      }
      trail.push({ cup: [cup[0], cup[1], cup[2]], drawer: scene.drawerOpen, state: [...pose] });
    }

    const held = sceneSuccess(options.plan, {
      object: cup,
      slides: container === null ? {} : { [container]: scene.drawerOpen },
      gripperOpen: (pose[5] ?? 0) > OPEN_JAW * 0.5,
    });
    episodes.push({
      index: scene.index,
      scene: scene.scene,
      success: fault === null && held === true,
      notRun: fault,
      cupStart: [scene.cupStart[0], scene.cupStart[1], scene.cupStart[2]],
      finalCup: [cup[0], cup[1], cup[2]],
      drawerOpen: scene.drawerOpen,
      start: [...scene.start],
      finalPose: [...pose],
      frames: fault === null && held === true ? null : trail,
    });
  }
  return episodes;
}

/** The frame rate a policy rollout's timestamps read as, carried so a row says the same thing. */
export const POLICY_FPS = DEMO_FPS;

/**
 * Whether this policy can be driven on this scene at all, checked before a single episode is scored.
 *
 * A checkpoint can be readable and still be the wrong policy for the world: trained on another
 * dataset's observation, or on a width this rollout cannot build. Discovering that at frame 0 of
 * episode 0 through an exception would turn a wiring fault into two hundred identical "not run"
 * rows and a rate that looks like a policy that does nothing — which is why the check is here, once,
 * and why the answer is a sentence naming the disagreement rather than a number.
 */
export function canDrive(policy: Policy, scene: PolicyScene): { readonly ok: true } | { readonly ok: false; readonly sentence: string } {
  let row: number[];
  try {
    row = observe(policy, [...scene.start.slice(0, 5), OPEN_JAW], scene, 0);
  } catch (error) {
    return { ok: false, sentence: `the checkpoint names an observation this rollout cannot build: ${error instanceof Error ? error.message : String(error)}` };
  }
  if (row.length !== policy.inputs) {
    return {
      ok: false,
      sentence: `the checkpoint was trained on ${policy.inputs} inputs and this rollout builds ${row.length} from ${policy.observation.join(', ')}, which is the observation the demonstrations were written in`,
    };
  }
  return { ok: true };
}
