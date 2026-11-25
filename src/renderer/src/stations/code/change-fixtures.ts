import type { ComposedChangeRequest } from '../../../../shared/change';

/**
 * Four change requests, so the panel is looked at rather than described.
 *
 * These are *requests*, not answers: the four bands are computed by the resolver
 * from the file and the text a change would leave, so a fixture that carried its own
 * bands would be the renderer's opinion of a consequence rather than Kepler's. Each
 * one names a real file under `fixtures/change/`, and `BASE` is that file byte for
 * byte — a test reads the two and fails if they drift, because a fixture that has
 * silently stopped describing the file would compute a diff nobody wrote.
 */

export const BASE = `name: real_image

image_shape: [3, 240, 320]
dataset_path: data/pusht_real/real_pusht_20230105

shape_meta: &shape_meta
  obs:
    camera_1:
      shape: [3, 240, 320]
      type: rgb
    robot_eef_pose:
      shape: [2]
      type: low_dim
  action:
    shape: [2]

policy:
  _target_: diffusion_policy.policy.diffusion_unet_image_policy.DiffusionUnetImagePolicy
  shape_meta: *shape_meta
  num_inference_steps: 100

dataloader:
  batch_size: 16
  num_workers: 4

training:
  batch_size: 16
  num_epochs: 200
  device: cpu
`;

export const FIXTURE_FILE = 'fixtures/change/real_pusht_image.yaml';

/**
 * A person interpolates a key that does not exist, so the file parses and a value
 * never resolves: the failure that arrives at load rather than at review, and the
 * reason band four exists.
 */
const FAIL_AFTER = BASE.replace(
  '  num_inference_steps: 100',
  '  num_inference_steps: 100\n  warmup: \${training.epochs}',
);

/**
 * A model's edit that cites the log line it came from, and that moves something the
 * run would use: workers carry no flag here, so the composition follows the file.
 */
const RUN_AFTER = BASE.replace('  num_workers: 4', '  num_workers: 8');

/** A person edits a value a flag already owns. */
const UNCHANGED_AFTER = BASE.replace('  batch_size: 16\n  num_epochs: 200', '  batch_size: 12\n  num_epochs: 200');

const CLI = ['--batch_size', '32', '--num_inference_steps', '20'];

export const CHANGE_FIXTURES = {
  'would-fail': {
    file: FIXTURE_FILE,
    after: FAIL_AFTER,
    author: { kind: 'human' },
    cli: CLI,
  },
  'would-run': {
    file: FIXTURE_FILE,
    after: RUN_AFTER,
    author: {
      kind: 'model',
      reference: 'log/2025-11-25/14-02-11_pusht_image.log:41, where the run asked for a smaller batch',
    },
    cli: CLI,
  },
  'would-run-unchanged': {
    file: FIXTURE_FILE,
    after: UNCHANGED_AFTER,
    author: { kind: 'human' },
    cli: CLI,
  },
  /** A model's edit with no reference: the resolver refuses it by name, before any band. */
  'no-reference': {
    file: FIXTURE_FILE,
    after: BASE.replace('  num_inference_steps: 100', '  num_inference_steps: 10'),
    author: { kind: 'model', reference: null },
    cli: CLI,
  },
} as const satisfies Record<string, ComposedChangeRequest>;

export type ChangeFixtureName = keyof typeof CHANGE_FIXTURES;

export const CHANGE_FIXTURE_NAMES = Object.keys(CHANGE_FIXTURES) as ChangeFixtureName[];

export function isChangeFixtureName(value: unknown): value is ChangeFixtureName {
  return typeof value === 'string' && value in CHANGE_FIXTURES;
}

/** The change a run asked for, from the hash it names. */
export function requestFromHash(hash: string): ComposedChangeRequest | null {
  const name = new URLSearchParams(hash.replace(/^#/, '')).get('change');
  return isChangeFixtureName(name) ? CHANGE_FIXTURES[name] : null;
}
