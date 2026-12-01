/**
 * The interleaved runner: two arms, one state, and the same state again.
 *
 * Even scenes run the candidate first, odd scenes the baseline, so drift in light, temperature or
 * the operator's own fatigue is shared between the arms instead of attached to whichever ran second.
 * `prepare` is called before each arm, not once per scene: the second arm must start from the same
 * restored state, and a caller that cannot restore it should refuse rather than run on a moved world.
 */
import type { PairArm } from '../experiment/paired.ts';

export interface InterleavePlan {
  readonly scene: number;
  readonly candidateFirst: boolean;
}

export function interleave(scenes: readonly number[]): readonly InterleavePlan[] {
  return scenes.map((scene, index) => ({ scene, candidateFirst: index % 2 === 0 }));
}

export interface InterleavedInput {
  readonly scenes: readonly number[];
  /** Restore the scene's initial state; called before each arm. */
  readonly prepare: (scene: number) => Promise<void> | void;
  readonly baseline: (scene: number) => Promise<boolean>;
  readonly candidate: (scene: number) => Promise<boolean>;
}

export interface InterleavedResult {
  readonly baseline: readonly PairArm[];
  readonly candidate: readonly PairArm[];
  readonly plan: readonly InterleavePlan[];
  readonly prepared: number;
}

export async function runInterleaved(input: InterleavedInput): Promise<InterleavedResult> {
  const plan = interleave(input.scenes);
  const baseline: PairArm[] = [];
  const candidate: PairArm[] = [];
  let prepared = 0;
  for (const step of plan) {
    const run = async (arm: (scene: number) => Promise<boolean>): Promise<PairArm> => {
      await input.prepare(step.scene);
      prepared += 1;
      try {
        return { scene: step.scene, success: await arm(step.scene), notRun: null };
      } catch (error) {
        return { scene: step.scene, success: false, notRun: error instanceof Error ? error.message : String(error) };
      }
    };
    if (step.candidateFirst) {
      candidate.push(await run(input.candidate));
      baseline.push(await run(input.baseline));
    } else {
      baseline.push(await run(input.baseline));
      candidate.push(await run(input.candidate));
    }
  }
  return { baseline, candidate, plan, prepared };
}
