/**
 * Driving the simulated rig by hand (K31, M7): data without hardware.
 *
 * The recorder asks an operator for each frame's action. Until K31 that was `pushOperator`, a
 * scripted placeholder walking to fixed corners; this is a person at the keyboard. The page sends
 * the direction held down (arrows or WASD, each axis -1, 0 or 1) and the operator moves the PushT
 * agent's target that way at a steady speed, inside the table, so a take is a real demonstration
 * recorded as LeRobot v3 by the same recorder, with no robot attached.
 */
import type { RigState } from '../rig/agent.ts';

/** PushT's table is 512 px; the agent is kept a margin inside it. */
const LOW = 16;
const HIGH = 496;
/** Pixels per recorder frame at full deflection: about a third of the table a second at 10 fps. */
export const TELEOP_SPEED = 16;

export class Teleop {
  private on = false;
  private dx = 0;
  private dy = 0;
  private target: [number, number] | null = null;

  setMode(on: boolean): { readonly on: boolean } {
    this.on = on;
    this.dx = 0;
    this.dy = 0;
    this.target = null;
    return { on };
  }

  get active(): boolean {
    return this.on;
  }

  /** The direction held now; anything outside -1..1 or not a number is read as still. */
  input(dx: unknown, dy: unknown): { readonly dx: number; readonly dy: number } {
    const axis = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? Math.max(-1, Math.min(1, Math.round(value))) : 0);
    this.dx = axis(dx);
    this.dy = axis(dy);
    return { dx: this.dx, dy: this.dy };
  }

  /** One frame's action: the target, moved by the held direction, starting where the agent is. */
  step(state: RigState): readonly number[] {
    const [x = 256, y = 256] = state.joints;
    const from = this.target ?? [x, y];
    const clamp = (value: number) => Math.max(LOW, Math.min(HIGH, value));
    this.target = [clamp(from[0] + this.dx * TELEOP_SPEED), clamp(from[1] + this.dy * TELEOP_SPEED)];
    return this.target;
  }
}

/** One per process: the recorder reads it, the page's keys write it. */
export const TELEOP = new Teleop();
