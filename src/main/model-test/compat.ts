/**
 * Will this model run on this benchmark? (K31 Task 1.2)
 *
 * The check reads what the model's `config.json` declares and what the benchmark's simulator
 * produces, and answers in one sentence. It decides three things before any GPU is touched:
 *
 * - **Refusals** a run could only fail on: not a LeRobot policy, a policy type LeRobot 0.7.0 does
 *   not have, a gated model on Kaggle (the Hugging Face token never leaves this Mac), weights too
 *   heavy for a free T4, or a state, action or camera count the simulator cannot supply.
 * - **The rename map**: LIBERO calls its cameras `image` and `image2` and SmolVLA calls them
 *   `camera1` and `camera2`; when the counts agree, the cameras are matched in order and the map is
 *   passed to `lerobot-eval` as `--rename_map`.
 * - **Verified or not** (owner's decision D4): matching shapes do not prove the actions mean the same
 *   thing, so only pairs on Kepler's verified list are "Verified"; every other run is labelled
 *   unverified and cannot be signed.
 */
import {
  isVerified,
  type Benchmark,
  type Compatibility,
  type ModelInspection,
  type ModelTestRunner,
} from '../../shared/model-test.ts';

/**
 * The policy types LeRobot 0.7.0 registers, each with the extra its code needs (read from the
 * 0.7.0 wheel: `PreTrainedConfig.register_subclass` names and the `Provides-Extra` list).
 */
export const POLICY_EXTRAS: Readonly<Record<string, readonly string[]>> = {
  act: [],
  tdmpc: [],
  vqbet: [],
  gaussian_actor: [],
  diffusion: ['diffusion'],
  smolvla: ['smolvla'],
  pi0: ['pi'],
  pi05: ['pi'],
  pi0_fast: ['pi'],
  groot: ['groot'],
  xvla: ['xvla'],
  eo1: ['eo1'],
  evo1: ['evo1'],
  dm05: ['dm05'],
  fastwam: ['fastwam'],
  flux3: ['flux3'],
  g05: ['g05'],
  lawam: ['lawam'],
  longwam: ['longwam'],
  molmoact2: ['molmoact2'],
  multi_task_dit: ['multi-task-dit'],
  vla_jepa: ['vla-jepa'],
  lingbot_va: ['lingbot-va'],
  lingbot_vla_v2: ['lingbot-vla-v2'],
  wall_oss_05: ['wall-oss-05'],
  wall_x: ['wallx'],
  fineart_vla: ['fineart-vla'],
  cosmos3_edge: ['cosmos3'],
  cosmos3_nano: ['cosmos3'],
};

/**
 * The weights a free Kaggle T4 (16 GB) can hold with room to run: 7.5 GB on disk. π0.5 at 7.47 GB
 * is just under; anything heavier is refused before it spends an install.
 */
export const T4_WEIGHT_LIMIT_BYTES = 7.5e9;

/** Camera slots a policy declares but fills with blanks when absent (π0's `empty_camera_0`). */
const EMPTY_CAMERA = /(^|\.)empty_camera_\d+$/;

function gigabytes(bytes: number): string {
  return `${(bytes / 1e9).toFixed(1)} GB`;
}

/** "an 8-number", "a 14-number": the article a spoken number takes. */
function article(count: number): string {
  return /^(8|11|18)(\d{2})*$/.test(String(count)) || /^8/.test(String(count)) ? 'an' : 'a';
}

function refused(line: string, sentence: string): Compatibility {
  return { ok: false, line, sentence };
}

export function checkCompat(model: ModelInspection, benchmark: Benchmark, runner: ModelTestRunner): Compatibility {
  const name = model.id;
  if ((model.gated || model.private) && runner === 'kaggle') {
    return refused(
      'Needs your Hugging Face token',
      `${name} is ${model.gated ? 'gated' : 'private'}, so it needs your Hugging Face token, and Kaggle runs only public models for now so the token never leaves this Mac.`,
    );
  }
  /** K31: a served model is asked over its protocol; its shapes are the server's to enforce. */
  if (model.policyType === 'served') {
    return {
      ok: true,
      line: 'Unverified setup',
      sentence: `${name} is served by its team, so Kepler can't read its inputs and outputs before the run: the observation mapping decides what it is shown, a mismatch fails at the first step, and the result is labelled unverified.`,
      extras: [],
      renameMap: {},
      verified: false,
    };
  }
  if (model.configProblem !== null || model.policyType === null) {
    return refused(
      'Not a LeRobot policy',
      `${name} can't be tested: ${model.configProblem ?? 'its config.json names no policy type'}.`,
    );
  }
  const extras = POLICY_EXTRAS[model.policyType];
  if (extras === undefined) {
    return refused(
      `Unknown policy "${model.policyType}"`,
      `LeRobot 0.7.0 has no "${model.policyType}" policy, so ${name} was probably made with a different LeRobot version.`,
    );
  }
  if (runner === 'kaggle' && model.weightBytes > T4_WEIGHT_LIMIT_BYTES) {
    return refused(
      `Too big for a free T4 (${gigabytes(model.weightBytes)})`,
      `${name}'s weights are ${gigabytes(model.weightBytes)}, more than a free Kaggle T4 can hold while it runs (${gigabytes(T4_WEIGHT_LIMIT_BYTES)}).`,
    );
  }

  /**
   * K31: an EnvHub simulator declares its shapes only when it runs, so Kepler cannot check them
   * here. The policy is still checked; the rest is LeRobot's to refuse, and the result is never
   * verified.
   */
  if (benchmark.envType === 'envhub') {
    return {
      ok: true,
      line: 'Unverified setup',
      sentence: `Kepler can't read ${benchmark.title}'s cameras, state or actions before it runs, so LeRobot will refuse a mismatch at the first step and the result is labelled unverified.`,
      extras: [...new Set(['evaluation', ...extras])],
      renameMap: {},
      verified: false,
    };
  }
  const state = model.inputs.find((feature) => feature.kind === 'STATE');
  if (state !== undefined && state.shape[0] !== benchmark.stateDim) {
    return refused(
      `Expects ${article(state.shape[0] ?? 0)} ${String(state.shape[0])}-number state`,
      `${name} expects a robot state of ${String(state.shape[0])} numbers and ${benchmark.title} gives ${String(benchmark.stateDim)}, so it was trained for a different robot.`,
    );
  }
  const action = model.outputs.find((feature) => feature.kind === 'ACTION');
  if (action === undefined) {
    return refused('Declares no action', `${name}'s config.json declares no action output, so there is nothing to send to ${benchmark.title}.`);
  }
  if (action.shape[0] !== benchmark.actionDim) {
    return refused(
      `Outputs ${String(action.shape[0])} actions, needs ${String(benchmark.actionDim)}`,
      `${name} outputs ${String(action.shape[0])} action numbers per step and ${benchmark.title} takes ${String(benchmark.actionDim)}, so it was trained for a different robot.`,
    );
  }

  const cameras = model.inputs.filter((feature) => feature.kind === 'VISUAL' && !EMPTY_CAMERA.test(feature.name)).map((feature) => feature.name);
  if (cameras.length > benchmark.cameras.length) {
    return refused(
      `Expects ${String(cameras.length)} cameras, gets ${String(benchmark.cameras.length)}`,
      `${name} expects ${String(cameras.length)} camera${cameras.length === 1 ? '' : 's'} and ${benchmark.title} has ${String(benchmark.cameras.length)}.`,
    );
  }
  /** Same names map to themselves; the rest are matched in order, which the unverified label covers. */
  const renameMap: Record<string, string> = {};
  const spare = benchmark.cameras.filter((camera) => !cameras.includes(camera));
  for (const camera of cameras) {
    if (benchmark.cameras.includes(camera)) continue;
    const source = spare.shift();
    if (source !== undefined) renameMap[source] = camera;
  }

  const verified = isVerified(model.id, model.revision, benchmark.id);
  const renamed = Object.entries(renameMap);
  const mapping = renamed.length === 0 ? '' : ` Cameras matched in order: ${renamed.map(([from, to]) => `${from.split('.').pop()!} → ${to.split('.').pop()!}`).join(', ')}.`;
  const shapes = `${String(cameras.length)} camera${cameras.length === 1 ? '' : 's'}, state ${String(state?.shape[0] ?? 'none')}, action ${String(action.shape[0])}`;
  return {
    ok: true,
    verified,
    renameMap,
    extras: [...new Set(['evaluation', ...extras, ...benchmark.extras])],
    line: verified ? `Verified on ${benchmark.title}` : 'Unverified setup',
    sentence: verified
      ? `Kepler has run ${name} on ${benchmark.title} at this commit and checked it (${shapes}).${mapping}`
      : `Shapes match (${shapes}), but Kepler hasn't checked that ${name}'s action format matches ${benchmark.title}, so its score is marked unverified and can't be signed.${mapping}`,
  };
}
