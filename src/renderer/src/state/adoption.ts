import { useCallback, useEffect, useState } from 'react';
import type { AdoptionReport, SourceProgress } from '../../../shared/adoption';
import { adoptionFromHash } from '../stations/adopt/adopt-fixtures';
import { useStacks } from './stacks';

/**
 * The flag that says the welcome was answered.
 *
 * It is a timestamp rather than `true` so a later version can tell an answer from this release
 * from one left by a beta, and so a support report can say when the person finished onboarding.
 */
const ONBOARDED = 'kepler:onboarded';

function readOnboarded(storage: Pick<Storage, 'getItem'> | undefined): boolean {
  try {
    return (storage?.getItem(ONBOARDED) ?? null) !== null;
  } catch {
    return false;
  }
}

function markOnboarded(storage: Pick<Storage, 'setItem'> | undefined): void {
  try {
    storage?.setItem(ONBOARDED, new Date().toISOString());
  } catch {
    // A refused store means the welcome shows again next launch, which is the safe failure.
  }
}

export interface AdoptionState {
  /** `reading` while the scan runs, `found` or `empty` once it answers, `dismissed` after. */
  readonly phase: 'idle' | 'reading' | 'found' | 'empty' | 'dismissed';
  readonly report: AdoptionReport | null;
  readonly progress: readonly SourceProgress[];
  readonly dismiss: () => void;
}

const STARTED: readonly SourceProgress[] = [
  { id: 'repository', label: 'reading the repository', detail: null, state: 'pending', skipped: null },
  { id: 'shell-history', label: 'reading shell history', detail: null, state: 'reading', skipped: null },
  { id: 'model-cache', label: 'reading the model cache', detail: null, state: 'pending', skipped: null },
  { id: 'outputs', label: 'reading outputs', detail: null, state: 'pending', skipped: null },
  { id: 'datasets', label: 'looking for datasets', detail: null, state: 'pending', skipped: null },
  { id: 'keybindings', label: 'reading your keys', detail: null, state: 'pending', skipped: null },
];

/**
 * The first launch, as the shell sees it.
 *
 * The scan runs once, when the surface mounts, and it is the machine's answer rather than
 * a fixture: what the window shows is what the main process read. A hash may name a state
 * for a capture, and only then is the report canned.
 *
 * The answer is persisted. A person who has seen the welcome once does not need the machine
 * walked again on every boot, and a scan on every launch is both slow and the reason the
 * overlay kept reappearing. The flag is written when the welcome is dismissed, which is also
 * the moment the person has seen what was found. A capture that names a frame still bypasses
 * it, because a screenshot must not depend on what this laptop has opened before.
 */
export function useAdoption(): AdoptionState {
  const [phase, setPhase] = useState<AdoptionState['phase']>('idle');
  const [report, setReport] = useState<AdoptionReport | null>(null);
  const [progress, setProgress] = useState<readonly SourceProgress[]>(STARTED);

  useEffect(() => {
    const hash = typeof window === 'undefined' ? '' : window.location.hash;
    const params = new URLSearchParams(hash.replace(/^#/, ''));
    // A capture names the frame it wants, and the first launch is not that frame.
    if (params.get('adopt') === 'none') {
      setPhase('idle');
      return undefined;
    }
    const named = adoptionFromHash(hash);
    if (named !== null) {
      setPhase(named.reading ? 'reading' : (named.report?.rows.length ?? 0) > 0 ? 'found' : 'empty');
      setReport(named.report);
      setProgress(named.reading ? STARTED : (named.report?.progress ?? STARTED));
      return undefined;
    }

    // Answered once is answered: no scan, no overlay, and Home already knows the stacks.
    if (readOnboarded(globalThis.localStorage)) {
      setPhase('dismissed');
      return undefined;
    }

    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (bridge?.adoption === undefined) {
      // A build with no scan says nothing and asks nothing: a first launch that pretended
      // to read the machine would be the worst possible first impression.
      setPhase('idle');
      return undefined;
    }

    let cancelled = false;
    setPhase('reading');
    const off = bridge.onAdoptionProgress((next) => {
      if (!cancelled) setProgress(next);
    });
    void bridge
      .adoption({})
      .then((answer) => {
        if (cancelled) return;
        setReport(answer);
        setProgress(answer.progress);
        setPhase(answer.rows.length > 0 ? 'found' : 'empty');
      })
      .catch(() => {
        // A scan that fails is not a machine with nothing on it, so it does not claim to
        // be one: the surface stays shut and the app opens on the brief as usual.
        if (!cancelled) setPhase('idle');
      });
    return () => {
      cancelled = true;
      off();
    };
  }, []);

  const dismiss = useCallback(() => {
    markOnboarded(globalThis.localStorage);
    // Home mounted behind this overlay and read the stacks before the person answered. Refreshing
    // the store here is what makes the picks appear without a restart.
    useStacks.getState().refresh();
    setPhase('dismissed');
  }, []);

  return { phase, report, progress, dismiss };
}
