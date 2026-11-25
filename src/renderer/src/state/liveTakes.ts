import { useCallback, useEffect, useRef, useState } from 'react';
import { takeFrom, type Take, type TakeRefusal } from '../../../shared/take';

/**
 * The shape E2 broadcasts: one per parsed line from a running child, with the runner's own
 * JSON untouched inside it. Nothing here reshapes the line; `takeFrom` reads it as written.
 */
export interface LiveAttemptEvent {
  readonly attemptId: string;
  readonly at: string;
  readonly event: Record<string, unknown>;
}

interface LiveBridge {
  onAttemptEvent?: (listener: (event: LiveAttemptEvent) => void) => () => void;
}

export interface LiveTakes {
  readonly takes: readonly Take[];
  readonly refusals: readonly TakeRefusal[];
  /** True while the child has not said it is done and has not exited. */
  readonly running: boolean;
  readonly exitCode: number | null;
  /** The number of episodes the run promised, when it promised one. */
  readonly expected: number | null;
  /**
   * Whether this subscription saw the run's first line. A panel that mounted after the run
   * started cannot claim the run came back short, because it never saw what passed before.
   */
  readonly sawStart: boolean;
}

/**
 * Takes as they arrive.
 *
 * Three rules, and each is here rather than in the panel because the panel cannot enforce
 * them. **Appended, never re-sorted**: a take is pushed onto the end of the array and
 * nothing orders the list afterwards, because a list that reorders under a person's cursor
 * loses their place and they blame the product. **Provisional while running**: the hook
 * reports `running`, and the panel prints a moving mean as a sentence with "so far" in it.
 * **Short runs say so**: the exit code and the promised count are both kept, so a run that
 * came back with seven of ten takes can say exactly that.
 *
 * A bridge with no subscription leaves everything empty and not running, which is the truth
 * on a build that cannot stream: the panel then shows what it was given.
 */
export function useLiveTakes(attemptId: string | null): LiveTakes {
  const [takes, setTakes] = useState<readonly Take[]>([]);
  const [refusals, setRefusals] = useState<readonly TakeRefusal[]>([]);
  const [running, setRunning] = useState(false);
  const [exitCode, setExitCode] = useState<number | null>(null);
  const [sawStart, setSawStart] = useState(false);
  const expected = useRef<number | null>(null);

  const reset = useCallback(() => {
    setTakes([]);
    setRefusals([]);
    setExitCode(null);
    setSawStart(false);
  }, []);

  useEffect(() => {
    reset();
    if (attemptId === null) {
      setRunning(false);
      return undefined;
    }
    const bridge = (typeof window === 'undefined' ? undefined : window.kepler) as LiveBridge | undefined;
    const subscribe = bridge?.onAttemptEvent;
    if (typeof subscribe !== 'function') {
      setRunning(false);
      return undefined;
    }

    setRunning(true);
    const off = subscribe((arrival) => {
      if (arrival.attemptId !== attemptId) return;
      const kind = typeof arrival.event['kind'] === 'string' ? arrival.event['kind'] : null;
      if (kind === 'start') {
        setSawStart(true);
        return;
      }
      if (kind === 'done') {
        setRunning(false);
        return;
      }
      if (kind === 'exit') {
        const code = arrival.event['code'];
        setExitCode(typeof code === 'number' ? code : null);
        setRunning(false);
        return;
      }
      // Only a line that is a take is offered to the take reader. A traceback or any other
      // line the child printed is not a refusal: it is the child talking, and turning it
      // into a red sentence would blame the record for the runner's noise.
      if (kind !== 'take' && typeof arrival.event['episode'] !== 'number') {
        return;
      }
      const reading = takeFrom(arrival.event, {
        attemptId,
        policy: null,
        config: null,
        at: arrival.at,
      });
      if (reading.take !== null) {
        // Appended. The order is arrival order, which is the order the runner produced.
        setTakes((was) => [...was, reading.take as Take]);
      }
      if (reading.refusal !== null) {
        setRefusals((was) => [...was, reading.refusal as TakeRefusal]);
      }
    });
    return off;
  }, [attemptId, reset]);

  return { takes, refusals, running, exitCode, expected: expected.current, sawStart };
}
