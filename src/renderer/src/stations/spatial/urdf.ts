/**
 * The URDF reader, re-exported from the shared embodiment module.
 *
 * B3 moved the parser so discovery in main and the viewport read one implementation. The viewport
 * keeps this import path; main imports `src/shared/embodiment/urdf-parse.ts` directly.
 */
export * from '../../../../shared/embodiment/urdf-parse.ts';
export type { UrdfJoint, UrdfJointType, UrdfModel, UrdfOrigin } from '../../../../shared/embodiment/urdf.ts';
