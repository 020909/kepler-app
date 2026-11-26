import { useEffect, useState, type JSX } from 'react';
import type { HypothesisFolder, TestedHypothesis } from '../../../main/hypothesis/index';
import { useWorkbench } from '@renderer/state/workbench';

/** The folder a capture names, or the open project's own `hypotheses/`. */
function folderFromHash(): string | null {
  if (typeof window === 'undefined') return null;
  const named = new URLSearchParams(window.location.hash.replace(/^#/, '')).get('hypotheses');
  return named !== null && named !== '' ? named : null;
}

const VERDICT_OPACITY: Record<string, string> = {
  supported: 'is-supported',
  refuted: 'is-refuted',
  undecidable: 'is-undecidable',
  stale: 'is-stale',
};

/**
 * The beliefs this folder holds, as rows.
 *
 * A hypothesis is a file a person writes, so the panel is a list rather than a form: one 28 pixel
 * row per file, the verdict it comes back with, and the sentence behind it. The verdict is never
 * computed here — `kepler test` and this panel call the same function, and a panel that decided
 * its own verdict would be the second implementation that makes the first one unreliable.
 */
export function HypothesesPanel(): JSX.Element | null {
  const projectRoot = useWorkbench((state) => state.root);
  const folder = folderFromHash() ?? (projectRoot === null ? null : `${projectRoot}/hypotheses`);
  const [tested, setTested] = useState<HypothesisFolder | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    if (folder === null) return undefined;
    const read = window.kepler?.hypotheses;
    if (typeof read !== 'function') {
      setRefusal('this build exposes no hypothesis channel');
      return undefined;
    }
    let live = true;
    void read(folder)
      .then((result) => {
        if (live) setTested(result);
      })
      .catch((reason: unknown) => {
        if (live) setRefusal(reason instanceof Error ? reason.message : String(reason));
      });
    return () => {
      live = false;
    };
  }, [folder]);

  if (folder === null) return null;

  return (
    <section className="inspector-section hypotheses" data-hypotheses={tested === null ? 'reading' : `${tested.tested.length}`}>
      <p className="inspector-heading">Hypotheses</p>
      {refusal === null ? null : (
        <p className="hypotheses-refusal mono" data-hypotheses-refusal>
          {refusal}
        </p>
      )}
      {tested !== null && tested.tested.length === 0 && tested.refusals.length === 0 ? (
        <p className="hypotheses-empty mono" data-hypotheses-empty>
          no hypothesis files in this folder
        </p>
      ) : null}
      {tested === null
        ? null
        : tested.tested.map((entry) => {
            const chosen = open === entry.hypothesis.id;
            return (
              <div key={entry.hypothesis.id} className="hypothesis-row" data-hypothesis={entry.hypothesis.id}>
                <button
                  type="button"
                  className={`hypothesis-line mono ${VERDICT_OPACITY[entry.result.verdict] ?? ''}`}
                  data-hypothesis-verdict={entry.result.verdict}
                  aria-expanded={chosen}
                  onClick={() => setOpen(chosen ? null : entry.hypothesis.id)}
                >
                  {entry.line}
                </button>
                {chosen ? <p className="hypothesis-card mono" data-hypothesis-card={entry.hypothesis.id}>{entry.result.reason}</p> : null}
              </div>
            );
          })}
      {tested === null
        ? null
        : tested.refusals.map((sentence) => (
            <p key={sentence} className="hypotheses-refusal mono" data-hypotheses-refusal>
              {sentence}
            </p>
          ))}
    </section>
  );
}

export type { TestedHypothesis };
