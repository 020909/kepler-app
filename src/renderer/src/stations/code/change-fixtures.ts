import type { ConfigEntry } from '../../../../shared/config';
import type { ChangeUnit } from './change';

/**
 * Four changes, one per verdict, so the panel is looked at rather than described.
 *
 * They are the same pushT workspace the rest of the product uses. The numbers are
 * the ones that make band two matter: `batch_size` moved by a flag rather than by
 * the file, and `action_dim` is where a dimension mismatch completes, looks
 * plausible and raises nothing.
 */

const FILE = 'config/train_diffusion_unet_real_image_workspace.yaml';

function entry(
  path: string,
  fileValue: string | null,
  resolvedValue: string | null,
  source: ConfigEntry['source'],
  origin: string | null,
): ConfigEntry {
  return { path, fileValue, resolvedValue, source, origin };
}

export const CHANGE_FIXTURES = {
  /** A person raises the action dimension; the dataset still declares six. */
  'would-fail': {
    file: FILE,
    verdict: 'would-fail',
    reason: 'action dim 7, the dataset declares 6: a mismatch that completes, reports a plausible loss, and raises nothing',
    author: { kind: 'person' },
    diff: [
      { kind: 'context', line: 16, text: 'policy:' },
      { kind: 'context', line: 17, text: '  _target_: diffusion_policy.policy.diffusion_unet_image_policy.DiffusionUnetImagePolicy' },
      { kind: 'remove', line: 18, text: '  shape_meta: ${shape_meta}' },
      { kind: 'add', line: 18, text: '  shape_meta:' },
      { kind: 'add', line: 19, text: '    action:' },
      { kind: 'add', line: 20, text: '      shape: [7]' },
      { kind: 'context', line: 21, text: '    obs:' },
      { kind: 'context', line: 22, text: '      image: {shape: [3, 96, 96], type: rgb}' },
    ],
    composition: [
      entry('policy.shape_meta.action.shape', '[6]', '[7]', 'file', null),
      entry('policy.num_inference_steps', '100', '20', 'cli', '--num_inference_steps'),
      entry('dataloader.batch_size', '64', '32', 'cli', '--batch_size'),
      entry('training.device', 'cpu', 'cuda:0', 'env', 'KEPLER_DEVICE'),
      entry('training.lr_scheduler.warmup', '${model.training.epochs}', '200', 'interpolation', 'model.training.epochs'),
    ],
    consequences: [
      'action dim 6 → 7, the dataset declares 6',
      'the policy writes a 7-vector the recorded actions cannot fill, so the loss is computed against a padded target',
      'check names do not move: no joint is renamed and no state index shifts',
    ],
  },

  /** A model's edit that cites the log line it came from. */
  'would-run': {
    file: FILE,
    verdict: 'would-run',
    reason: 'every value resolves and the target loads, with batch size taken from the flag',
    author: { kind: 'model', reference: 'log/2025-11-25/14-02-11_pusht_image.log:41, where the run asked for a smaller batch' },
    diff: [
      { kind: 'context', line: 34, text: 'dataloader:' },
      { kind: 'context', line: 35, text: '  _target_: diffusion_policy.dataset.pusht_image_dataset.PushTImageDataset' },
      { kind: 'remove', line: 36, text: '  batch_size: 16' },
      { kind: 'add', line: 36, text: '  batch_size: 8' },
      { kind: 'context', line: 37, text: '  num_workers: 4' },
    ],
    composition: [
      entry('dataloader.batch_size', '8', '32', 'cli', '--batch_size'),
      entry('dataloader.num_workers', '4', '4', 'file', null),
      entry('policy.num_inference_steps', '100', '20', 'cli', '--num_inference_steps'),
      entry('training.lr_scheduler.warmup', '${model.training.epochs}', '200', 'interpolation', 'model.training.epochs'),
    ],
    consequences: [
      'action dim 6 → 6, the dataset declares 6',
      'the edit is overridden at load: batch_size comes from --batch_size, not from the file',
      'check names do not move',
    ],
  },

  /** A person edits a value a flag already owns, so the file changes and the run does not. */
  'would-run-unchanged': {
    file: FILE,
    verdict: 'would-run-unchanged',
    reason: 'the file changed and every value that matters is set by a flag, so the run composes to the same thing',
    author: { kind: 'person' },
    diff: [
      { kind: 'context', line: 51, text: 'training:' },
      { kind: 'remove', line: 52, text: '  batch_size: 16' },
      { kind: 'add', line: 52, text: '  batch_size: 12' },
      { kind: 'context', line: 53, text: '  num_epochs: 200' },
    ],
    composition: [
      entry('training.batch_size', '12', '32', 'cli', '--batch_size'),
      entry('training.num_epochs', '200', '200', 'file', null),
    ],
    consequences: ['action dim 6 → 6, the dataset declares 6', 'check names do not move'],
  },

  /** A model's edit with no reference, which is refused before anybody can accept it. */
  'no-reference': {
    file: FILE,
    verdict: 'would-run',
    reason: 'every value resolves and the target loads',
    author: { kind: 'model', reference: null },
    diff: [
      { kind: 'context', line: 61, text: 'policy:' },
      { kind: 'remove', line: 62, text: '  num_inference_steps: 100' },
      { kind: 'add', line: 62, text: '  num_inference_steps: 10' },
    ],
    composition: [
      entry('policy.num_inference_steps', '10', '10', 'file', null),
      entry('dataloader.batch_size', '64', '32', 'cli', '--batch_size'),
    ],
    consequences: ['action dim 6 → 6, the dataset declares 6', 'check names do not move'],
  },
} as const satisfies Record<string, ChangeUnit>;

export type ChangeFixtureName = keyof typeof CHANGE_FIXTURES;

export const CHANGE_FIXTURE_NAMES = Object.keys(CHANGE_FIXTURES) as ChangeFixtureName[];

export function isChangeFixtureName(value: unknown): value is ChangeFixtureName {
  return typeof value === 'string' && value in CHANGE_FIXTURES;
}

/** The change the application shows, from the hash a run names. */
export function changeFromHash(hash: string): ChangeUnit | null {
  const name = new URLSearchParams(hash.replace(/^#/, '')).get('change');
  return isChangeFixtureName(name) ? CHANGE_FIXTURES[name] : null;
}
