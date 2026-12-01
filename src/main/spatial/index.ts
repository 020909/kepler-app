/**
 * The arm the solver poses and the reachability check judges, assembled from the chain the window
 * already draws.
 *
 * The chain lives in `src/shared/embodiment/so101.ts`, so main and the window read one table rather
 * than two copies that agree until the first joint correction. This module assembles the arm the
 * solver poses and the reachability check judges; the forward-kinematics arithmetic still lives in
 * the renderer's spatial station and is the remaining boundary A4 moves.
 *
 * There is one SO-101 in this application: the joint table the viewport draws, the sweep casts
 * against and the labelled reconstruction replays. A main process that owned its own copy for the
 * agent's sake would be a second arm, and a task the agent said was reachable would be one the pane
 * cannot perform. `tests/inverse-kinematics.test.ts` pins the shared chain to the fixture the
 * viewport is pinned to.
 *
 * The tool point is the jaw's own tip, which is the point `toolPoint` reads and the viewport draws,
 * so a pose this file solves is a pose a surface can draw without a second conversion. The chain it
 * walks is the file's whole tree — the fixed `gripper_frame_joint` included — because a driver that
 * skipped half the model would be the first step towards the second copy.
 */
import { framesForChain, transformPoint } from '../../renderer/src/stations/spatial/kinematics.ts';
import { SO101_GRASP, SO101_PROXIES, SO101_TOOL_CHAIN } from '../../shared/embodiment/so101.ts';
import { stretchedPose, type Axes, type IkForward, type IkModel } from '../../shared/inverse-kinematics.ts';
import { checkReachability, type Arm, type ReachabilityReading, type ReachabilityRequest } from '../../shared/reachability.ts';

/** The tool: the far end of the last capsule in the chain, which is the jaw's tip. */
const TOOL = SO101_PROXIES[SO101_PROXIES.length - 1];
const TOOL_LINK = TOOL?.link ?? '';
const TOOL_TIP: readonly [number, number, number] = TOOL?.tip ?? [0, 0, 0];

/** A frame's three axes out of a column-major four by four, which is the layout the chain writes. */
function axesOfFrame(frame: Float64Array): Axes {
  return [
    [frame[0] as number, frame[1] as number, frame[2] as number],
    [frame[4] as number, frame[5] as number, frame[6] as number],
    [frame[8] as number, frame[9] as number, frame[10] as number],
  ];
}

/** The chain's tool, for one pose: the same arithmetic the viewport's `toolPoint` runs. */
function forward(pose: readonly number[]): IkForward {
  const frame = framesForChain(SO101_TOOL_CHAIN, pose).get(TOOL_LINK);
  if (frame === undefined) {
    return { tool: [0, 0, 0] };
  }
  return { tool: transformPoint(frame, TOOL_TIP), axes: axesOfFrame(frame) };
}

/**
 * The radius of the column the base stands in: the base link's capsule, which reaches 0.0388 m out
 * from the base frame and sweeps 0.030 m around it. A drawer whose path passes inside this is a
 * drawer no pose can open.
 */
const BASE_PROXY = SO101_PROXIES[0];
const COLUMN =
  BASE_PROXY === undefined
    ? 0.069
    : Math.hypot(BASE_PROXY.tip[0], BASE_PROXY.tip[1]) + BASE_PROXY.radius;

/**
 * The joints that move, which is what a pose carries. Derived from the chain rather than restated,
 * so a fixed joint added to or taken out of the model cannot shift an angle onto the wrong joint.
 */
const JOINTS = SO101_TOOL_CHAIN.filter((joint) => joint.type !== 'fixed').map((joint) => ({
  name: joint.name,
  limit: joint.limit,
}));

const MODEL: IkModel = { joints: JOINTS, forward };

/**
 * How far the tool reaches, computed from the chain rather than typed into a sentence: a declared
 * reach stops being true when a joint table is corrected, and a sentence reading a stale reach
 * refuses the wrong task.
 *
 * Measured on the first check rather than at import, because this module is mounted at startup and
 * a search of the joint space is forty milliseconds nobody should pay to open a window.
 */
let measured: number | null = null;
function reach(): number {
  measured ??= stretchedPose(MODEL).reach;
  return measured;
}

export const SO101_ARM: Arm = {
  ...MODEL,
  opening: SO101_GRASP.opening,
  clearance: SO101_GRASP.clearance,
  get reach(): number {
    return reach();
  },
  column: COLUMN,
};

/** The check, against this build's arm. One call, one line, no dataset and no run needed. */
export function checkScene(request: ReachabilityRequest): ReachabilityReading {
  return checkReachability(request, SO101_ARM);
}
