/**
 * K31: where common robot-learning frameworks write checkpoints, relative to one training run's
 * folder, as the watch's patterns: {step} is the step (or epoch) number, * any name.
 */
export const CHECKPOINT_LAYOUTS = [
  { id: 'lerobot', name: 'LeRobot', pattern: 'checkpoints/{step}/pretrained_model', run: 'outputs/train/<run>' },
  { id: 'rsl-rl', name: 'Isaac Lab (rsl_rl)', pattern: 'model_{step}.pt', run: 'logs/rsl_rl/<experiment>/<date>' },
  { id: 'diffusion-policy', name: 'Diffusion Policy', pattern: 'checkpoints/epoch={step}-*.ckpt', run: 'data/outputs/<date>/<time>_<name>' },
  { id: 'openpi', name: 'openpi', pattern: '{step}/params', run: 'checkpoints/<config>/<experiment>' },
  { id: 'robomimic', name: 'robomimic', pattern: 'models/model_epoch_{step}*.pth', run: '<experiment>/<date>' },
] as const;

export type CheckpointLayoutId = (typeof CHECKPOINT_LAYOUTS)[number]['id'];
