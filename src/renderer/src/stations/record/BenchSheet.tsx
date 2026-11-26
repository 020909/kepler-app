import { useMemo, type JSX } from 'react';
import type { RigRecord } from '../../../../shared/rig';
import {
  BENCH_PROBES,
  alternatingProtocol,
  benchAvailability,
  benchVerdict,
  commissioningLine,
  requiredPairs,
  type Commissioning,
} from '../../../../shared/bench';

const RATES = { left: 0.7, right: 0.85 } as const;

/**
 * The bench: a 320 pixel sheet of four rows, one parameter each, and the commissioning line beneath.
 *
 * Each row states what it can be asked *of this rig*. Three of the four need something this
 * simulated arm does not have — an image observation, a second camera, a handle on the object in a
 * physics model — and a row that cannot run says which, in the place a zero would otherwise sit and
 * read like a measurement.
 */
export function BenchSheet({
  record,
  observationWidth,
  truthLabel,
}: {
  readonly record: RigRecord | null;
  /** How many values the fluid reading carries, or null before the first state has arrived. */
  readonly observationWidth: number | null;
  /** The condition the campaign believes in, and the one it is up against. */
  readonly truthLabel?: { readonly left: string; readonly right: string };
}): JSX.Element {
  const availability = useMemo(() => benchAvailability(record, observationWidth), [record, observationWidth]);

  /**
   * The two rates a hypothesis would declare, fixed here rather than typed in: the sheet's job is to
   * show that a trial count follows from a hypothesis, and a pair of inputs that only this surface
   * could hold would be a control with nothing behind it. The editable version belongs with the
   * campaign's own hypothesis record.
   */
  const rates = RATES;
  const commissioning = useMemo<Commissioning | null>(() => {
    const required = requiredPairs(rates.left, rates.right, 0.05, 0.8);
    if (required === null) return null;
    return {
      hypothesis: 'the two conditions score differently on this task',
      left: { label: truthLabel?.left ?? 'without the intervention', rate: rates.left },
      right: { label: truthLabel?.right ?? 'with the intervention', rate: rates.right },
      required,
    };
  }, [rates, truthLabel]);

  const protocol = commissioning === null ? [] : alternatingProtocol(commissioning);

  return (
    <div className="bench-sheet" data-bench-sheet={commissioning === null ? 'no-hypothesis' : 'commissioned'}>
      <p className="bench-title mono">probe bench · four questions, one parameter each</p>
      <ol className="bench-rows">
        {BENCH_PROBES.map((probe) => {
          const state = availability.find((row) => row.id === probe.id) ?? null;
          return (
            <li key={probe.id} className="bench-row" data-bench-row={probe.id} data-bench-state={state?.can === true ? 'ready' : 'cannot'}>
              <span className="bench-label">{probe.label}</span>
              <span className="bench-parameter mono">
                {probe.parameter}: {probe.default}
              </span>
              <span className="bench-measures">{state?.can === true ? `measures ${probe.measures}` : (state?.reason ?? 'no reason recorded')}</span>
            </li>
          );
        })}
      </ol>

      <div className="bench-commissioning" data-bench-commissioning>
        <p className="bench-conditions mono">
          {commissioning === null
            ? 'the two conditions are the same rate, so no trial count would separate them'
            : `${commissioning.left.label} ${Math.round(commissioning.left.rate * 100)}% against ${commissioning.right.label} ${Math.round(commissioning.right.rate * 100)}%`}
        </p>
        <p className="bench-line mono" data-bench-line>
          {commissioning === null
            ? 'declare two different rates and the run says how many pairs it needs'
            : commissioningLine({ commissioning, taken: 0, leftFailures: 0, rightFailures: 0 })}
        </p>
        {commissioning === null ? null : (
          <p className="bench-protocol mono" data-bench-protocol>
            alternating · {protocol.filter((side) => side === 'left').length} and {protocol.filter((side) => side === 'right').length} ·{' '}
            {protocol.slice(0, 6).join(', ')}…
          </p>
        )}
      </div>

      {/* Said in the line rather than left to a document: a demonstration of the arithmetic must not
          read as a commissioned run, or a lab would point at this and spend a week on it. */}
      <p className="bench-declared" data-bench-declared>
        both rates are declared constants on this build, not read from a hypothesis record, so this shows the arithmetic and the protocol
        rather than a commissioned run
      </p>

      <p className="bench-verdict" data-bench-verdict>
        {benchVerdict(availability, commissioning)}
      </p>
    </div>
  );
}
