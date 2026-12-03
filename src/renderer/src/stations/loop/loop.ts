/**
 * The loop's surface, as a pure reading of the run's own rows.
 *
 * Everything here either copies a value the run produced or counts the steps it produced it in. No
 * statistic is computed in this file, because a surface that computes one is a second source of
 * truth and the second source is how a number gets invented. What the renderer is allowed to do is
 * decide *what to call* a row — waiting, running, done, refused — from the order the loop runs in,
 * and format a number the loop already formatted for its own line.
 */
import { STEPS, STEP_LABEL, type ExperimentResult, type ExperimentStep, type FailureGroup, type StepName } from '../../../../shared/experiment.ts';

export type RowState = 'waiting' | 'running' | 'ran' | 'refused' | 'skipped' | 'working';

/** What one row of the nine shows. */
export interface RowView {
  readonly step: StepName;
  /** The station's own words for the step, from the vocabulary the loop already publishes. */
  readonly label: string;
  readonly state: RowState;
  /** The sentence the step produced, or null while it has not. */
  readonly sentence: string | null;
  /** The step's own duration, measured by the step rather than by the window. */
  readonly ms: number | null;
  /** A label the row's own data carries, such as the provenance of a generated dataset. */
  readonly note: string | null;
  readonly data: Readonly<Record<string, unknown>>;
}

/**
 * The nine rows, from the rows that have landed and whether the run is still going.
 *
 * The step in flight is the first one that has not landed, and only while the run is in flight —
 * which is the loop's own order rather than a guess about it. A refused row does not stop the run
 * on its own: `train` refuses in this build and the evaluation still happens, so the stop is
 * whatever the trial's `stoppedAt` says and nothing else.
 */
export function rowsOf(options: {
  readonly steps: readonly ExperimentStep[];
  readonly running: boolean;
}): readonly RowView[] {
  const landed = new Map(options.steps.map((row) => [row.step, row]));
  /**
   * The step in flight is the first one with no row, unless a row already says it is working.
   *
   * A long step reports itself, so the panel can name what it is waiting for and how long it has
   * been waiting rather than leaving the counter at the step before it.
   */
  const working = options.steps.find((row) => row.status === 'working')?.step ?? null;
  let inFlight = working === null;
  return STEPS.map((step) => {
    const row = landed.get(step);
    if (row !== undefined) {
      return {
        step,
        label: STEP_LABEL[step],
        state: row.status,
        sentence: row.sentence,
        ms: row.ms,
        note: noteOf(step, row.data),
        data: row.data,
      };
    }
    const state: RowState = options.running && inFlight ? 'running' : 'waiting';
    if (state === 'running') inFlight = false;
    return { step, label: STEP_LABEL[step], state, sentence: null, ms: null, note: null, data: {} };
  });
}

/** What a row's data says about itself that its sentence does not already say out loud. */
function noteOf(step: StepName, data: Readonly<Record<string, unknown>>): string | null {
  if (step !== 'demonstrate') return null;
  const generated = data['generated'];
  if (generated === null || typeof generated !== 'object') return null;
  return (generated as { kind?: unknown }).kind === 'generated' ? 'generated' : null;
}

/** A rate as the loop prints it: one decimal place, from the loop's own number. */
export function pct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

/** A duration in seconds, to one place, from the loop's own milliseconds. */
export function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)} s`;
}

/**
 * A duration the way T3 Code and OpenWork print one: whole seconds, then minutes and seconds, then
 * hours and minutes — "12s", "1m 05s", "2h 03m". No tenths: a tenth of a second is noise on a line
 * a person reads, and the exact figure is still in the row's `data-loop-ms`.
 */
export function elapsedLabel(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  if (total < 60) return `${total}s`;
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return `${minutes}m ${String(total % 60).padStart(2, '0')}s`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
}

/**
 * A finished step prints no time, as T3 Code's work log does: the turn carries one total ("Worked
 * for 12s") and each step is one line. The exact figure stays on the row's `data-loop-ms`.
 */
export function stepClock(_ms: number | null): string {
  return '';
}

/**
 * One honesty label, in the loop's own words.
 *
 * These are not the surface's opinion of the result: each one copies a field the run wrote about
 * itself, and the ids are stable so a probe can assert the label arrived rather than that the panel
 * looked right.
 */
export interface Label {
  readonly id: 'simulated' | 'untrained-baseline' | 'absent-episodes';
  readonly name: string;
  readonly sentence: string;
}

export function honestyOf(result: ExperimentResult): readonly Label[] {
  const labels: Label[] = [
    {
      id: 'simulated',
      name: 'simulated',
      // A free tier is a piece of hardware and the number depends on it being named, so the card the
      // fit ran on travels with the environment rather than living in the training row alone.
      sentence: `${result.environment.simulator} · ${result.environment.models}${result.environment.hardware === null ? '' : ` · fitted on ${result.environment.hardware}`}`,
    },
  ];
  if (result.policy.kind === 'untrained-baseline') {
    labels.push({ id: 'untrained-baseline', name: 'untrained baseline', sentence: result.metric });
  }
  if (result.heldOut.notRun > 0) {
    labels.push({
      id: 'absent-episodes',
      name: 'absent',
      sentence: `${result.heldOut.notRun} of ${result.heldOut.episodes} held-out episodes did not run, so they are in no interval above`,
    });
  }
  return labels;
}

/**
 * What the number is a number *of*, in one line, beside the number and at the same weight.
 *
 * A rate of 100% is a true number and a dangerous one: on this build it is the scripted carry's
 * score on scenes the same generator made, and a reader who has to open the panel to find that out
 * has already believed it. So the loop's own metric sentence sits under the number, and when not
 * one held-out episode failed, the line says which instrument the number came from.
 *
 * The clauses are read rather than derived: `policy.kind` says nothing was trained, `heldOut.notRun`
 * says how many episodes never ran, and the groups carry the failure counts the loop already
 * grouped and totalled for its own row.
 */
export function whatOf(result: ExperimentResult, groups: readonly FailureGroup[]): { readonly text: string; readonly floor: boolean } {
  const nothingFailed = result.heldOut.notRun === 0 && groups.reduce((sum, group) => sum + group.count, 0) === 0;
  if (result.policy.kind !== 'untrained-baseline' || !nothingFailed) {
    return { text: result.metric, floor: false };
  }
  return {
    text: `${result.metric}. Not one held-out episode failed, so this is a fact about the scripted controller meeting its own predicate in a scene it generated — not a policy's reach`,
    floor: true,
  };
}

/**
 * The claim's own state, from the two facts the run recorded about it.
 *
 * A claim nobody was present to sign is still complete and still checkable, so the surface says
 * `unsigned` as a statement of fact and never as a failure: the one line that means something in
 * this product is the line somebody signed, and a product that cried wolf about its absence would
 * teach a person to skip it.
 */
/**
 * The claim's own state, from the two facts the run recorded about it.
 *
 * A claim nobody was present to sign is still complete and still checkable, so the surface says
 * `unsigned` as a statement of fact and never as a failure: the one line that means something in
 * this product is the line somebody signed, and a product that cried wolf about its absence would
 * teach a person to skip it.
 *
 * **Who was there decides it, not the verifier.** The two facts are independent — a claim whose
 * numbers the bundled verifier accepted is still unsigned when nobody stood behind it — and that
 * fourth combination, verified by the arithmetic and signed by nobody, is the one a packaged
 * physics run produced. Reading `verified` first made the surface announce `Verified` for a claim
 * no person had signed *and* hide the button that offers the signature, so the promise this product
 * makes went missing exactly when it should have appeared.
 */
export function claimState(claim: { readonly verified: boolean; readonly presence: { readonly present: boolean } }): 'verified' | 'unsigned' | 'unverifiable' {
  if (!claim.presence.present) return 'unsigned';
  return claim.verified ? 'verified' : 'unverifiable';
}

/** The line a person reads when the claim is not signed, in the product's own words. */
export const UNSIGNED = 'unsigned · a person must be at the machine to sign';

/**
 * The word a row's chip carries.
 *
 * A claim that is complete and checkable but signed by nobody is refused by the *verifier*, and the
 * loop records that as a refused step. The chip says `unsigned` instead, because that is what
 * happened and because a person who reads `refused` beside a written claim learns the wrong lesson
 * about the one line in this product that means something.
 */
export function stateWord(
  row: RowView,
  claim: { readonly verified: boolean; readonly presence: { readonly present: boolean } } | null,
  words: Readonly<Record<RowState, string>>,
): string {
  if (row.step === 'claim' && row.state === 'refused' && claim !== null && !claim.verified && !claim.presence.present) {
    return 'unsigned';
  }
  return words[row.state];
}

/** "now", "4m", "2h", "3d": the relative time Cursor and Devin print under an answer. */
export function ago(at: number, now: number = Date.now()): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 45) return 'now';
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86_400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86_400)}d ago`;
}
