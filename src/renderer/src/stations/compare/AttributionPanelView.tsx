import { useEffect, useState, type JSX } from 'react';
import { refusalSentence } from '../../../../shared/refusal';
import type { AttributionAnswer, AttributionRequest } from '../../../../shared/panels';
import type { AttributionPanel as Panel } from '../../../../main/attribution/panel';
import './attribution.css';

type AttributionBridge = { readonly attributionPanel?: (request: AttributionRequest) => Promise<AttributionAnswer> } | undefined;

function bridge(): AttributionBridge {
  return (typeof window === 'undefined' ? undefined : window.kepler) as AttributionBridge;
}

/** What to do to get content, in the words a person can act on rather than "no data". */
const NOTHING_NAMED =
  'No two runs are named yet. Attribution compares one failed episode with a passing baseline on the same clock, so it needs both step logs: a physics run writes them under the folder’s own physics/ directory, one file per episode.';

/**
 * The attribution panel: where a run left its baseline, which joint moved, and which single factor
 * flips the outcome when it is ablated.
 *
 * Every number and every sentence comes from `attributionPanel` in the main process, which builds
 * them where the report is; this file places them. The distinction is the whole point of the module
 * it draws: a surface that composed its own sentence could describe an attribution the report does
 * not hold, and the ranked causes are a claim about a causal test, not a hunch about a timeline.
 *
 * The panel draws three states and never blurs them: no runs named, an artifact that is missing
 * (named, with the sentence that says a step log is what a failure is measured against), and a
 * ranking with its verdict. Nothing here is a placeholder that looks like a result.
 */
export function AttributionPanel({ request }: { readonly request: AttributionRequest | null }): JSX.Element {
  const [panel, setPanel] = useState<Panel | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const failed = request?.failed ?? null;
  const baseline = request?.baseline ?? null;
  const ablations = request?.ablations ?? null;
  const root = request?.root ?? null;

  useEffect(() => {
    const call = bridge();
    if (typeof call?.attributionPanel !== 'function') return;
    let live = true;
    void call
      .attributionPanel({ root, failed, baseline, ablations })
      .then((answer) => {
        if (!live) return;
        if (answer.ok) {
          setPanel(answer.panel);
          setRefusal(null);
          return;
        }
        setPanel(null);
        setRefusal(answer.sentence);
      })
      .catch((error: unknown) => {
        if (!live) return;
        setPanel(null);
        setRefusal(refusalSentence(error));
      });
    return () => {
      live = false;
    };
  }, [root, failed, baseline, ablations]);

  const state = refusal !== null ? 'refused' : panel === null ? 'reading' : panel.error !== null ? 'error' : panel.empty !== null ? 'empty' : 'ranked';

  return (
    <section className="attribution" aria-label="Attribution" data-attribution={state}>
      <header className="attribution-head">
        <h3 className="attribution-title">Attribution</h3>
        <p className="attribution-sub">{panel === null ? 'one failed episode, one passing baseline' : panel.headline}</p>
      </header>

      {refusal === null ? null : (
        <p className="attribution-note" role="alert" data-attribution-refused>
          {refusal}
        </p>
      )}

      {panel === null ? null : panel.error !== null ? (
        <p className="attribution-note" role="alert" data-attribution-error>
          {panel.error}
        </p>
      ) : panel.empty !== null ? (
        <p
          className="attribution-note clamp-1"
          data-attribution-empty
          title={`${panel.empty}${failed === null || baseline === null ? ` ${NOTHING_NAMED}` : ''}`}
        >
          {panel.empty}
          {failed === null || baseline === null ? ` ${NOTHING_NAMED}` : ''}
        </p>
      ) : (
        <>
          {panel.marker === null ? null : (
            <p className="attribution-marker" data-attribution-marker={panel.marker.signal}>
              {panel.marker.sentence}
            </p>
          )}

          <ol className="attribution-causes" data-attribution-causes={panel.causes.length}>
            {panel.causes.map((cause) => (
              <li key={`${cause.rank}-${cause.factor}`} className="attribution-cause">
                <p className="attribution-cause-line">{cause.sentence}</p>
                <ul className="attribution-evidence">
                  {cause.evidence.map((link) => (
                    <li key={`${cause.factor}-${link.label}`} className="attribution-evidence-row" data-evidence={link.kind}>
                      {link.label}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>

          <p className="attribution-verdict" data-attribution-verdict={panel.verdict}>
            {panel.verdict === 'cause'
              ? 'one ablation flips the outcome, so one factor is ranked and it is named above'
              : panel.verdict === 'coupled'
                ? 'no single ablation flips an outcome: the failure is coupled, and this panel does not name one cause'
                : 'fewer than two trials per ablation, so nothing is ranked: a single trial is not a cause'}
          </p>
        </>
      )}
    </section>
  );
}
