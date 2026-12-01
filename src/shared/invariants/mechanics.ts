import type { Vec3 } from '../embodiment/types.ts';

export type Matrix3 = readonly [Vec3, Vec3, Vec3];

function symmetric(matrix: Matrix3): boolean {
  const epsilon = 1e-9;
  return (
    Math.abs(matrix[0][1] - matrix[1][0]) <= epsilon &&
    Math.abs(matrix[0][2] - matrix[2][0]) <= epsilon &&
    Math.abs(matrix[1][2] - matrix[2][1]) <= epsilon
  );
}

/** Eigenvalues of a symmetric 3x3 by Jacobi rotations, sorted ascending. */
function eigenvalues(matrix: Matrix3): readonly [number, number, number] {
  const a = [
    [matrix[0][0], matrix[0][1], matrix[0][2]],
    [matrix[1][0], matrix[1][1], matrix[1][2]],
    [matrix[2][0], matrix[2][1], matrix[2][2]],
  ];
  for (let iteration = 0; iteration < 64; iteration += 1) {
    let p = 0;
    let q = 1;
    let largest = Math.abs(a[0]![1]!);
    if (Math.abs(a[0]![2]!) > largest) { p = 0; q = 2; largest = Math.abs(a[0]![2]!); }
    if (Math.abs(a[1]![2]!) > largest) { p = 1; q = 2; largest = Math.abs(a[1]![2]!); }
    if (largest < 1e-12) break;
    const app = a[p]![p]!;
    const aqq = a[q]![q]!;
    const apq = a[p]![q]!;
    const angle = 0.5 * Math.atan2(2 * apq, aqq - app);
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    for (let k = 0; k < 3; k += 1) {
      const akp = a[k]![p]!;
      const akq = a[k]![q]!;
      a[k]![p] = c * akp - s * akq;
      a[k]![q] = s * akp + c * akq;
    }
    for (let k = 0; k < 3; k += 1) {
      const apk = a[p]![k]!;
      const aqk = a[q]![k]!;
      a[p]![k] = c * apk - s * aqk;
      a[q]![k] = s * apk + c * aqk;
    }
  }
  return [a[0]![0]!, a[1]![1]!, a[2]![2]!].sort((left, right) => left - right) as [number, number, number];
}

/** Whether a 3x3 inertia tensor is symmetric, positive definite and obeys the triangle inequality. */
export function inertiaIsPhysical(matrix: Matrix3): { readonly ok: boolean; readonly reason: string | null } {
  if (!symmetric(matrix)) {
    return { ok: false, reason: 'the inertia tensor is not symmetric' };
  }
  const moments = eigenvalues(matrix);
  if (moments.some((value) => !(value > 0))) {
    return { ok: false, reason: `the principal moments are ${moments.map((value) => value.toFixed(4)).join(', ')}, so the tensor is not positive definite` };
  }
  if (moments[0]! + moments[1]! < moments[2]! - 1e-9) {
    return { ok: false, reason: `the principal moments ${moments.map((value) => value.toFixed(4)).join(', ')} fail the triangle inequality` };
  }
  return { ok: true, reason: null };
}
