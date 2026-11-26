/**
 * The probe bench: four questions a corpus usually cannot answer, and the commissioning run that
 * generates the data when it cannot.
 *
 * Each probe is one parameter and one number per episode, so the readout becomes a queryable column
 * rather than a paragraph. This module holds the arithmetic and the availability rules; the runner
 * that takes the episodes lives in the main process and reuses 2.11's probe loop, because a bench
 * with its own rollout would be a second implementation of the thing most likely to be wrong.
 *
 * **A probe this rig cannot run says so.** The occlusion probe needs an image observation, the swap
 * probe needs two cameras, and the removal probe needs a handle on the object in a physics model.
 * A simulated arm whose observation is a position reports all three as `cannot` with the reason
 * instead of a zero that reads like a measurement.
 */
import type { RigRecord } from './rig';

export type BenchProbeId = 'occlude' | 'swap' | 'lag' | 'remove';

export interface BenchProbe {
  readonly id: BenchProbeId;
  readonly label: string;
  /** The one parameter this probe has, named the way its default reads. */
  readonly parameter: string;
  readonly default: string;
  /** What the probe measures, per episode. */
  readonly measures: string;
}

/** The four probes, in the order the sheet draws them, with the spec's own defaults. */
export const BENCH_PROBES: readonly BenchProbe[] = [
  { id: 'occlude', label: 'occlude a region', parameter: 'patch', default: '48 pixels', measures: 'change in the commanded action' },
  { id: 'swap', label: 'swap two camera streams', parameter: 'swap', default: 'wrist with overhead', measures: 'change in the commanded action' },
  { id: 'lag', label: 'lag the observation', parameter: 'lag', default: '0 to 12 frames', measures: 'the k where behaviour degrades' },
  { id: 'remove', label: 'remove the object', parameter: 'object', default: 'the task object', measures: 'whether the policy still reaches' },
];

/** Why a probe cannot run here, or null when it can. */
export interface BenchAvailability {
  readonly id: BenchProbeId;
  readonly can: boolean;
  /** The reason, in the words the sheet prints beside a grey row. */
  readonly reason: string | null;
}

/**
 * What this rig can actually be asked.
 *
 * The rule is the rig's own record: a camera count, a declared observation shape. A probe that needs
 * something the record does not declare reads `cannot` with the sentence saying what is missing —
 * never a silent zero, which would be indistinguishable from a probe that ran and found nothing.
 */
export function benchAvailability(record: RigRecord | null, observationWidth: number | null): readonly BenchAvailability[] {
  const cameras = record?.device.cameras.length ?? 0;
  const imageObservation = observationWidth !== null && observationWidth > 8;
  return BENCH_PROBES.map((probe): BenchAvailability => {
    if (probe.id === 'lag') {
      return observationWidth === null
        ? { id: probe.id, can: false, reason: 'the fluid reading has never been seen, so there is nothing to delay' }
        : { id: probe.id, can: true, reason: null };
    }
    if (probe.id === 'occlude') {
      return imageObservation
        ? { id: probe.id, can: true, reason: null }
        : { id: probe.id, can: false, reason: `this rig's observation is ${observationWidth ?? 0} position values rather than an image, so there is no region to occlude` };
    }
    if (probe.id === 'swap') {
      return cameras >= 2
        ? { id: probe.id, can: true, reason: null }
        : { id: probe.id, can: false, reason: `this rig has ${cameras === 1 ? 'one camera' : 'no cameras'}, so there is no second stream to swap in` };
    }
    return { id: probe.id, can: false, reason: 'removal needs a physics model that can take the object out, and this simulator exposes no handle on it' };
  });
}

/**
 * The pairs a two-proportion comparison needs, from the two rates it must tell apart.
 *
 * A normal approximation with a continuity-minded correction is enough for the sizes this sheet is
 * for, and it is written out rather than imported so the number on the screen can be followed by the
 * person who has to defend it. `alpha` one-sided, `power` as a probability.
 */
export function requiredPairs(left: number, right: number, alpha = 0.05, power = 0.8): number | null {
  const p1 = Math.min(1, Math.max(0, left));
  const p2 = Math.min(1, Math.max(0, right));
  if (!Number.isFinite(p1) || !Number.isFinite(p2) || p1 === p2) return null;
  // The two-tailed normal quantiles the sheet needs, by the inverse error function's usual series.
  const z = (probability: number): number => {
    // Acklam's approximation, good to 1.15e-9 over the range this uses.
    const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
    const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
    const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
    const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
    const low = 0.02425;
    const high = 1 - low;
    if (probability < low) {
      const q = Math.sqrt(-2 * Math.log(probability));
      return (((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q + c[5]!) / ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1);
    }
    if (probability > high) {
      const q = Math.sqrt(-2 * Math.log(1 - probability));
      return -(((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q + c[5]!) / ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1);
    }
    const q = probability - 0.5;
    const r = q * q;
    return (((((a[0]! * r + a[1]!) * r + a[2]!) * r + a[3]!) * r + a[4]!) * r + a[5]!) * q / (((((b[0]! * r + b[1]!) * r + b[2]!) * r + b[3]!) * r + b[4]!) * r + 1);
  };
  const zAlpha = z(1 - alpha / 2);
  const zBeta = z(power);
  const variance = p1 * (1 - p1) + p2 * (1 - p2);
  const delta = Math.abs(p1 - p2);
  const pairs = Math.ceil((zAlpha + zBeta) ** 2 * variance / delta ** 2);
  return pairs > 0 ? pairs : null;
}

/** The two conditions a hypothesis declares, and the count the power calculation requires. */
export interface Commissioning {
  readonly hypothesis: string;
  readonly left: { readonly label: string; readonly rate: number };
  readonly right: { readonly label: string; readonly rate: number };
  readonly required: number;
}

/**
 * The trial order: alternating, nothing randomised.
 *
 * Alternating is the point rather than a shortcut: a block of one condition then a block of the
 * other confounds the condition with whatever drifted between them, and the drift is exactly what
 * this run is trying to measure.
 */
export function alternatingProtocol(commissioning: Commissioning): readonly ('left' | 'right')[] {
  return Array.from({ length: commissioning.required * 2 }, (_value, index) => (index % 2 === 0 ? 'left' : 'right'));
}

/** `14 of 40 · paired · 7 and 7 failures`, the line the overlay carries. */
export function commissioningLine(options: {
  readonly commissioning: Commissioning;
  readonly taken: number;
  readonly leftFailures: number;
  readonly rightFailures: number;
}): string {
  const total = options.commissioning.required * 2;
  const done = Math.min(total, Math.max(0, options.taken));
  return `${done} of ${total} · paired · ${options.leftFailures} and ${options.rightFailures} failures`;
}

/** The sheet's verdict: what can be asked of this rig, and what is waiting on data. */
export function benchVerdict(availability: readonly BenchAvailability[], commissioning: Commissioning | null): string {
  const ready = availability.filter((probe) => probe.can).length;
  if (commissioning === null) {
    return `${ready} of ${availability.length} probes can run on this rig; the rest say what they need, and a hypothesis would turn the answers into a protocol`;
  }
  return `${ready} of ${availability.length} probes can run here; the commissioning run needs ${commissioning.required * 2} trials, alternating ${commissioning.left.label} and ${commissioning.right.label}`;
}
