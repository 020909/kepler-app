import { useCallback, useEffect, useRef, useState } from 'react';
import type { CodePaneState } from '../../../shared/code';
import { refusalSentence } from '../../../shared/refusal';

/**
 * The agent's record for one folder, kept current.
 *
 * The pane refetches rather than accumulating deltas: a chunk of a command's output can arrive
 * twenty times a second and a half-applied delta is a pane that disagrees with the record. Events
 * are coalesced into one refetch, so a burst of output costs one read of the turn's rows.
 */
export function useAgentRecord(root: string | null): {
  readonly state: CodePaneState | null;
  readonly refusal: string | null;
  readonly refresh: () => void;
} {
  const [state, setState] = useState<CodePaneState | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const live = useRef(true);

  const load = useCallback(() => {
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (root === null || typeof bridge?.agentState !== 'function') {
      setState(null);
      return;
    }
    void bridge
      .agentState(root)
      .then((next) => {
        if (!live.current) return;
        setState(next);
        setRefusal(null);
      })
      .catch((error: unknown) => {
        if (!live.current) return;
        setRefusal(refusalSentence(error));
      });
  }, [root]);

  const schedule = useCallback(() => {
    if (timer.current !== null) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      load();
    }, 60);
  }, [load]);

  useEffect(() => {
    live.current = true;
    load();
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    const unsubscribe = typeof bridge?.onAgentEvent === 'function' ? bridge.onAgentEvent(() => schedule()) : null;
    return () => {
      live.current = false;
      if (timer.current !== null) {
        clearTimeout(timer.current);
        timer.current = null;
      }
      unsubscribe?.();
    };
  }, [load, schedule]);

  return { state, refusal, refresh: load };
}
