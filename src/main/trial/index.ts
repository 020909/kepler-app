/**
 * Reading the trial off two evaluations (spec 2.21).
 *
 * The trial's own harness — running the candidate and the baseline one state at a time through
 * `lerobot-eval` — is not in this build, and pretending otherwise would be the exact dishonesty this
 * product exists to refuse. What is here is the bookkeeping the statistic needs, read from what the
 * record already holds: two evaluations of the same sample, one per arm, whose per-episode outcomes
 * are the pair. The states are the episodes the sample carries, and a state one evaluation scored and
 * the other did not is a half-run row rather than a zero.
 *
 * The consequence is stated where a reader meets it: this fills the ledger from evaluations that were
 * *recorded*, not from a trial this application interleaved itself. The interleaving plan and the
 * blindness are the shape a live trial will use, and the statistic is the same one.
 */
import { readRolloutOutcomes } from '../fossil/rollouts.ts';
import {
  countsOf,
  planOf,
  resolved,
  trialLine,
  verdictOf,
  type TrialRow,
  type TrialRequest,
  type TrialReport,
  type TrialState,
} from '../../shared/trial.ts';

function statesFrom(outcomes: { readonly failed: ReadonlyMap<number, boolean | null> }, label: string): TrialState[] {
  return [...outcomes.failed.keys()].sort((left, right) => left - right).map((episode) => ({
    id: String(episode),
    label: `${label} episode ${episode}`,
  }));
}

export async function readTrial(request: TrialRequest): Promise<TrialReport> {
  const root = request.root ?? '';
  const candidate = await readRolloutOutcomes(root, request.arms.candidate);
  const baseline = await readRolloutOutcomes(root, request.arms.baseline);
  const refusal =
    candidate.refusal !== null
      ? `the candidate arm cannot be read: ${candidate.refusal}`
      : baseline.refusal !== null
        ? `the baseline arm cannot be read: ${baseline.refusal}`
        : null;
  const states = statesFrom(candidate, request.sample);
  const baselineStates = statesFrom(baseline, request.sample);

  const rows: TrialRow[] = states.map((state) => {
    const baselineState = baselineStates.find((one) => one.id === state.id);
    const candidateFailed = candidate.failed.get(Number(state.id));
    const baselineFailed = baseline.failed.get(Number(state.id));
    return {
      state,
      cells: [
        { arm: 'candidate', success: candidateFailed === null || candidateFailed === undefined ? null : !candidateFailed },
        {
          arm: 'baseline',
          success:
            baselineState === undefined || baselineFailed === null || baselineFailed === undefined ? null : !baselineFailed,
        },
      ],
    };
  });
  const counts = countsOf(rows);
  return {
    sample: request.sample,
    rows,
    counts,
    verdict: verdictOf(counts),
    line: trialLine(rows, counts),
    plan: planOf(states).map((one) => ({ state: one.state.id, arm: one.arm })),
    refusal,
  };
}

/** The number of rows both arms scored, for a caller that wants the pairing without the whole report. */
export function pairedRows(report: TrialReport): number {
  return report.rows.filter((row) => resolved(row)).length;
}
