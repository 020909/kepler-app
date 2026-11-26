import { linkFrames } from '@renderer/stations/spatial/kinematics';
import { SO101_JOINTS } from '@renderer/stations/spatial/so101';
import {
  reconstruct,
  type LinkPoint,
  type ReconstructionStreams,
  type ReconstructionView,
} from '../../../../shared/reconstruction.ts';

/**
 * The reconstruction's geometry, which is the arm the window already draws.
 *
 * `kinematics.ts` decides where the model's links sit for a pose and `urdf.ts` parsed the file that
 * table was taken from, so the reconstruction walks the same chain the visualise station draws rather
 * than a second copy of it: a reconstruction that measured a different arm would be a second arm.
 * The link frames are the model's own — no capsule, no invented jaw length — because the claim it
 * makes is about millimetres of the published model, not about this build's picture of it.
 */
export const ARM_JOINTS = SO101_JOINTS.map((joint) => ({ name: joint.name, limit: joint.limit }));

export function armLinkPoints(pose: readonly number[]): readonly LinkPoint[] {
  const points: LinkPoint[] = [];
  for (const [link, frame] of linkFrames(pose)) {
    points.push({ link, at: [frame[12] ?? 0, frame[13] ?? 0, frame[14] ?? 0] });
  }
  return points;
}

/** One episode's streams, replayed through the arm model and held against the recorded joints. */
export function reconstructionOf(streams: ReconstructionStreams): ReconstructionView {
  return reconstruct(streams, { joints: ARM_JOINTS, frames: armLinkPoints });
}
