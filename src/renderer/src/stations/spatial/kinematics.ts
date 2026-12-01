/**
 * Forward kinematics, re-exported from the shared embodiment module.
 *
 * A4 moved the arithmetic out of the station so `src/main/` and the viewport run one chain: the
 * sweep, the solver and the drawn arm cannot drift into two arms. The viewport keeps this import
 * path, and `src/main/` now imports `src/shared/embodiment/kinematics.ts` directly.
 */
export * from '../../../../shared/embodiment/kinematics.ts';
