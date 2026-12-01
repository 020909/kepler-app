/**
 * The SO-101 table, re-exported from the shared embodiment module.
 *
 * A2 moved the data out of the renderer so `src/main/` can read the arm without importing a
 * station. This file stays as the viewport's import path; A3 switches the main-process readers
 * to `src/shared/embodiment/so101.ts` and can then delete the indirection if nothing in the
 * renderer needs it.
 */
export {
  SO101_SOURCE,
  SO101_JOINTS,
  SO101_CHAIN,
  SO101_TOOL_CHAIN,
  SO101_GRASP,
  SO101_PROXIES,
  ZERO_POSE,
  scriptedPose,
  SO101_EMBODIMENT,
} from '../../../../shared/embodiment/so101.ts';

export type { LinkProxy, Pose } from '../../../../shared/embodiment/so101.ts';
