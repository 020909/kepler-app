/**
 * Two arms over the same scenes, paired.
 *
 * Pairing is the whole argument: the scripted plan and the trained policy are scored on the same
 * sealed scene, so the difference is a difference of arms and not of samples. The interval is
 * Newcombe's paired score interval (method 10), and the p value is the exact McNemar test over the
 * scenes the arms disagreed on.
 */
export interface PairedScene {
  readonly scene: number;
  readonly baseline: boolean;
  readonly trained: boolean;
}

export interface PairedResult {
  /** Scenes both arms ran; scenes either arm could not run are excluded and counted. */
  readonly scenes: number;
  /** Every paired scene, so the 2x2, the interval and the p value can be recomputed from the claim. */
  readonly pairs: readonly PairedScene[];
  readonly excluded: number;
  readonly both: number;
  readonly trainedOnly: number;
  readonly baselineOnly: number;
  readonly neither: number;
  readonly baseline: { readonly successes: number; readonly rate: number };
  readonly trained: { readonly successes: number; readonly rate: number };
  /** trained - baseline, as a fraction. */
  readonly difference: number;
  readonly low: number;
  readonly high: number;
  readonly confidence: number;
  readonly method: string;
  readonly p: number;
  readonly pMethod: string;
  readonly sentence: string;
}
