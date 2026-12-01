/**
 * The two training recipes the beta can afford, and the arithmetic around them.
 *
 * ACT is the small baseline that fits a Kaggle T4; SmolVLA is the compact VLA attempt with the
 * vision trunk frozen, LoRA adapters, batch one, gradient checkpointing and 4-bit weights. Every
 * number here is declared so a preflight can refuse before an upload: the estimate is a calculation
 * over the episode count and the recipe, not a promise; the quota check reads the remaining hours.
 */
export type RecipeId = 'act' | 'smolvla';

export interface TrainingRecipe {
  readonly id: RecipeId;
  readonly label: string;
  readonly epochs: number;
  readonly batchSize: number;
  readonly quantization: 'none' | '4bit';
  readonly lora: boolean;
  readonly freezeVision: boolean;
  readonly gradientCheckpointing: boolean;
  /** Measured or declared minutes per thousand episodes for one epoch on the target. */
  readonly minutesPerThousandEpisodesPerEpoch: number;
}

export const ACT_RECIPE: TrainingRecipe = {
  id: 'act', label: 'ACT', epochs: 400, batchSize: 8, quantization: 'none', lora: false, freezeVision: false, gradientCheckpointing: false, minutesPerThousandEpisodesPerEpoch: 0.9,
};

export const SMOLVLA_RECIPE: TrainingRecipe = {
  id: 'smolvla', label: 'SmolVLA', epochs: 20, batchSize: 1, quantization: '4bit', lora: true, freezeVision: true, gradientCheckpointing: true, minutesPerThousandEpisodesPerEpoch: 6.5,
};

export function estimateTraining(input: { readonly episodes: number; readonly recipe: TrainingRecipe }): { readonly epochs: number; readonly minutes: number; readonly gpuHours: number } {
  const minutes = (input.episodes / 1000) * input.recipe.minutesPerThousandEpisodesPerEpoch * input.recipe.epochs;
  return { epochs: input.recipe.epochs, minutes: Math.max(1, Math.round(minutes)), gpuHours: Math.round((minutes / 60) * 100) / 100 };
}

export function quotaPreflight(input: { readonly remainingHours: number; readonly estimate: { readonly gpuHours: number } }): { readonly ok: boolean; readonly sentence: string } {
  if (input.remainingHours <= 0) return { ok: false, sentence: `no GPU hours remain this week (${input.remainingHours} h), so this fit cannot start; the quota resets on a fixed day and is not reset by the app` };
  if (input.estimate.gpuHours > input.remainingHours) return { ok: false, sentence: `this fit is estimated at ${input.estimate.gpuHours} GPU-hours and ${input.remainingHours} remain` };
  return { ok: true, sentence: `estimated ${input.estimate.gpuHours} GPU-hours of ${input.remainingHours} remaining` };
}

/** A checkpoint can resume only when the optimizer and training state travelled with the weights. */
export function resumeEligibility(files: readonly string[]): { readonly ok: boolean; readonly sentence: string } {
  const hasWeights = files.some((file) => file.endsWith('model.safetensors') || file.endsWith('pytorch_model.bin'));
  const hasOptimizer = files.some((file) => file.includes('optimizer'));
  const hasState = files.some((file) => file.includes('training_state') || file.endsWith('trainer_state.json'));
  if (!hasWeights) return { ok: false, sentence: 'no weights in this checkpoint, so there is nothing to resume' };
  if (!hasOptimizer || !hasState) return { ok: false, sentence: `weights-only checkpoint: ${hasOptimizer ? 'the optimizer state is missing' : hasState ? 'the training state is missing' : 'the optimizer and training state are missing'}` };
  return { ok: true, sentence: 'weights, optimizer and training state are present' };
}

export type FailureCode = 'OOM' | 'QUOTA' | 'TIMEOUT' | 'NAN' | 'AUTH' | 'NETWORK' | 'UNKNOWN';

export function classifyFailure(message: string): FailureCode {
  const text = message.toLowerCase();
  if (/out of memory|cuda oom|memoryerror/.test(text)) return 'OOM';
  if (/quota|429|rate limit|session count/.test(text)) return 'QUOTA';
  if (/timeout|timed out|12 hour|session expired/.test(text)) return 'TIMEOUT';
  if (/nan|not finite|diverged/.test(text)) return 'NAN';
  if (/401|403|unauthor|invalid.*key|credential/.test(text)) return 'AUTH';
  if (/network|connection|dns|socket/.test(text)) return 'NETWORK';
  return 'UNKNOWN';
}

export function budgetStop(input: { readonly spentMinutes: number; readonly capMinutes: number }): { readonly stop: boolean; readonly sentence: string } {
  const spent = input.spentMinutes / input.capMinutes;
  return { stop: spent >= 0.95, sentence: `spent ${(spent * 100).toFixed(0)}% of the ${input.capMinutes}-minute cap` };
}

/** One OOM retry at half the batch, then a sentence; never a third attempt. */
export function oomPolicy(attempt: number): { readonly retry: boolean; readonly batchScale: number; readonly sentence: string } {
  if (attempt <= 0) return { retry: true, batchScale: 0.5, sentence: 'out of memory: retrying once at half the batch' };
  return { retry: false, batchScale: 1, sentence: 'out of memory again after the halved batch; this recipe does not fit the target and is reported rather than retried' };
}
