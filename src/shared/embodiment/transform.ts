import type { Quaternion } from './types.ts';

/**
 * URDF's fixed-axis roll-pitch-yaw, in radians, as the shared canonical quaternion.
 *
 * The formula is the standard Rz(yaw) Ry(pitch) Rx(roll) half-angle product. It lives here so the
 * SO-101 table and a discovered URDF convert rpy through one function rather than two spellings.
 */
export function quaternionFromRpy([roll, pitch, yaw]: readonly [number, number, number]): Quaternion {
  const cr = Math.cos(roll / 2);
  const sr = Math.sin(roll / 2);
  const cp = Math.cos(pitch / 2);
  const sp = Math.sin(pitch / 2);
  const cy = Math.cos(yaw / 2);
  const sy = Math.sin(yaw / 2);
  return {
    x: sr * cp * cy - cr * sp * sy,
    y: cr * sp * cy + sr * cp * sy,
    z: cr * cp * sy - sr * sp * cy,
    w: cr * cp * cy + sr * sp * sy,
  };
}
