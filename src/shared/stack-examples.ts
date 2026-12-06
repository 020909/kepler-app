/**
 * Example chips for the stack a person said they use (B8).
 *
 * The welcome asks what a team works with and stores a set of stacks. Home's chips were a fixed
 * LeRobot pair, so a ROS 2 team's first screen offered a cup grasp and an Isaac team's offered a
 * drawer. This module turns the saved answer into chips that are true for that stack: ROS 2 gets a
 * bag, a topic and a bring-up; Isaac gets Isaac Lab, Newton and Cosmos. Every sentence is a request a
 * person can edit in the composer and nothing runs until they send it, so no example claims a result.
 *
 * LeRobot keeps its existing chips because they are the ones already resolved by SceneSketch. A stack
 * Kepler has no examples for falls back to LeRobot rather than inventing a path or a command.
 */
export type ExampleStack = 'lerobot' | 'ros2' | 'isaac';

export interface StackExample {
  readonly id: string;
  readonly title: string;
  readonly sentence: string;
  /** The glyph the Loop station draws; the station maps it to its own icon set. */
  readonly glyph: 'hand' | 'package' | 'search' | 'radio' | 'server' | 'database' | 'gauge';
  readonly stack: ExampleStack;
}

const LEROBOT: readonly StackExample[] = [
  { id: 'wide', title: 'Grasp', sentence: 'pick up the wide cup', glyph: 'hand', stack: 'lerobot' },
  { id: 'place', title: 'Pick and place', sentence: 'pick up the red cup and put it in the drawer', glyph: 'package', stack: 'lerobot' },
];

const ROS2: readonly StackExample[] = [
  { id: 'ros2-bag', title: 'Record a bag', sentence: 'record a rosbag2 of /joint_states and /camera/image_raw for 30 seconds', glyph: 'radio', stack: 'ros2' },
  { id: 'ros2-topic', title: 'Replay a topic', sentence: 'replay /joint_states from the last bag and compare it with the commanded actions', glyph: 'server', stack: 'ros2' },
  { id: 'ros2-bringup', title: 'Bring up the arm', sentence: 'bring up the SO-101 over ROS 2 and check that every joint answers', glyph: 'gauge', stack: 'ros2' },
];

const ISAAC: readonly StackExample[] = [
  { id: 'isaac-task', title: 'Isaac task', sentence: 'run the Isaac Lab reach task and record 20 episodes', glyph: 'database', stack: 'isaac' },
  { id: 'isaac-newton', title: 'Newton job', sentence: 'compile the pick-and-place scene in Newton and compare its contacts with Isaac', glyph: 'server', stack: 'isaac' },
  { id: 'isaac-cosmos', title: 'Cosmos job', sentence: 'render the pick-and-place scene in Cosmos and check the camera frames', glyph: 'search', stack: 'isaac' },
];

/** The one stack the chips speak for: LeRobot first, then ROS 2, then Isaac. */
export function exampleStack(stacks: readonly string[] | null | undefined): ExampleStack {
  if (stacks === null || stacks === undefined || stacks.length === 0) return 'lerobot';
  if (stacks.includes('lerobot')) return 'lerobot';
  if (stacks.includes('ros2')) return 'ros2';
  if (stacks.includes('isaac')) return 'isaac';
  return 'lerobot';
}

export function examplesFor(stacks: readonly string[] | null | undefined): readonly StackExample[] {
  const stack = exampleStack(stacks);
  return stack === 'ros2' ? ROS2 : stack === 'isaac' ? ISAAC : LEROBOT;
}
