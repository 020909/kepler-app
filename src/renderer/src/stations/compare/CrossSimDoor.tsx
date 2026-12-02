import { useCallback, useState, type JSX } from 'react';
import type { CrossSimAnswer } from '../../../../shared/panels';
import { refusalSentence } from '../../../../shared/refusal';
import type { CrossSimReport } from '../../../../shared/simulator-cross-sim';
import { CrossSimPanel } from './CrossSimPanel';

type CrossSimBridge = { readonly crossSim?: () => Promise<CrossSimAnswer> } | undefined;

function bridge(): CrossSimBridge {
  return (typeof window === 'undefined' ? undefined : window.kepler) as CrossSimBridge;
}

/**
 * The door to the cross-simulator comparison.
 *
 * The panel itself was built, labelled and never imported, so the comparison a person can run had no
 * way onto a screen. This is the way: the panel, and above it the one control that asks the main
 * process to run both regimes over the same model. With nothing run yet the panel draws its own
 * empty sentence; after a press it draws either the report the physics produced or the sentence
 * naming what stopped it, and it never draws a comparison nobody ran.
 *
 * The comparison is asked for on a press rather than on mount because it steps physics twice: a
 * station that ran it whenever the tab opened would spend two minutes of the machine on a surface
 * nobody looked at.
 */
export function CrossSimDoor(): JSX.Element {
  const [report, setReport] = useState<CrossSimReport | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  const run = useCallback((): void => {
    const call = bridge();
    if (typeof call?.crossSim !== 'function') return;
    setRunning(true);
    setRefusal(null);
    void call
      .crossSim()
      .then((answer) => {
        if (answer.ok) {
          setReport(answer.report);
          return;
        }
        setReport(null);
        setRefusal(answer.sentence);
      })
      .catch((error: unknown) => {
        // A refusal is content, not a crash, and it reads in the one place every surface does.
        setReport(null);
        setRefusal(refusalSentence(error));
      })
      .finally(() => setRunning(false));
  }, []);

  return (
    <>
      <CrossSimPanel report={report} onRun={run} running={running} />
      {refusal === null ? null : (
        <p className="cross-sim-refusal" role="alert" data-cross-sim-refusal>
          {refusal}
        </p>
      )}
    </>
  );
}
