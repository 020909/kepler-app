/**
 * The smoke test: a proposal runs for a bounded moment before anybody spends a sealed suite on it.
 *
 * A sealed comparison is the most expensive honest thing in the product — thirty paired scenes, both
 * arms, one run — so a patch that does not parse, or that hangs, must fail somewhere cheaper first.
 * Two caps bound it: 200 simulator steps and thirty seconds of wall clock. The step count is the
 * contract; the clock is the guard for a run that will not come back.
 *
 * The budget can be lowered by a caller and never raised. A test that needs a 200 ms bound says so,
 * and a caller that asks for 400 steps is given 200, because the cap is the promise this file keeps.
 */
export const SMOKE_STEPS = 200;
export const SMOKE_MS = 30_000;

export interface SmokeBudget {
  readonly steps: number;
  readonly ms: number;
}

export interface SmokeRunAnswer {
  readonly ok: boolean;
  readonly steps: number;
  readonly sentence: string;
}

export interface SmokeOutcome {
  readonly ok: boolean;
  readonly steps: number;
  readonly ms: number;
  readonly timedOut: boolean;
  readonly sentence: string;
}

export interface SmokeInput {
  readonly run: (budget: SmokeBudget & { readonly signal: AbortSignal }) => Promise<SmokeRunAnswer>;
  /** Only ever lowers the cap. */
  readonly budget?: { readonly steps?: number; readonly ms?: number };
}

function capped(requested: number | undefined, cap: number): number {
  if (requested === undefined || !Number.isFinite(requested)) return cap;
  return Math.max(0, Math.min(cap, Math.floor(requested)));
}

export async function smokeTest(input: SmokeInput): Promise<SmokeOutcome> {
  const budget: SmokeBudget = {
    steps: capped(input.budget?.steps, SMOKE_STEPS),
    ms: capped(input.budget?.ms, SMOKE_MS),
  };
  const started = Date.now();
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, budget.ms);

  try {
    const answer = await input.run({ ...budget, signal: controller.signal });
    const ms = Date.now() - started;
    /**
     * A run that answered after its deadline did not respect the cap, whatever it answered: the
     * point of the bound is that nothing waits on it, so the late answer is reported as the timeout
     * it was rather than as a pass that happened to arrive.
     */
    if (timedOut) {
      return { ok: false, steps: answer.steps, ms, timedOut: true, sentence: `the smoke test passed its ${budget.ms} ms cap and only then answered after ${answer.steps} steps` };
    }
    if (!answer.ok) {
      return { ok: false, steps: answer.steps, ms, timedOut: false, sentence: `the smoke test failed after ${answer.steps} of ${budget.steps} steps: ${answer.sentence}` };
    }
    if (answer.steps > budget.steps) {
      return {
        ok: false,
        steps: answer.steps,
        ms,
        timedOut: false,
        sentence: `the smoke test ran ${answer.steps} steps where its cap is ${budget.steps}, so it did not respect the bound it was given`,
      };
    }
    return { ok: true, steps: answer.steps, ms, timedOut: false, sentence: `the smoke test passed in ${answer.steps} steps and ${ms} ms` };
  } catch (error) {
    const ms = Date.now() - started;
    const detail = error instanceof Error ? error.message : String(error);
    if (timedOut) {
      return { ok: false, steps: 0, ms, timedOut: true, sentence: `the smoke test passed its ${budget.ms} ms cap without answering (${detail})` };
    }
    return { ok: false, steps: 0, ms, timedOut: false, sentence: `the smoke test could not run: ${detail}` };
  } finally {
    clearTimeout(timer);
  }
}
