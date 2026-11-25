import { useCallback, useEffect, useState, type JSX } from 'react';
import type { ComposedChange } from '../../../../shared/change';
import { ProposalCard } from '@renderer/components/ProposalCard';
import {
  BANDS,
  diffLines,
  dispositionLine,
  panelRefusal,
  type ChangeDisposition,
} from './change';

export interface ChangePanelProps {
  /** The four bands, as the resolver computed them. Null when there is no change. */
  readonly change: ComposedChange | null;
  /**
   * The resolver's refusal, when it refused to compose: a model's edit that cited
   * nothing. Printed as given, because the wording is the resolver's own.
   */
  readonly refusal?: string | null;
  /** The reference the edit rests on, when it came from a model. Printed, never implied. */
  readonly reference?: string | null;
  readonly disposition?: ChangeDisposition | null;
  /**
   * Applies the text and resolves once the file is written. When it is absent the
   * build has no apply path, and an acceptance is a preview that says so.
   */
  readonly onAccept?: (change: ComposedChange) => void;
  /**
   * Refuses. Nothing is stored for a refusal: not a diff fragment, not a proposal,
   * not a disposition a later surface could read as a decision.
   */
  readonly onRefuse?: (change: ComposedChange) => void;
}

const SIGN: Record<'add' | 'remove' | 'context', string> = {
  add: '+',
  remove: '\u2212',
  context: ' ',
};

/**
 * The composed change: four bands, one panel, and the gesture that is the product.
 *
 * A person changes something, reads the four bands, and then accepts or refuses.
 * Band two is the emphasised one because it is the band that says which flag or
 * interpolation decided a value rather than what a file says, and band four is
 * words with a reason rather than a colour, so a change that would fail at load can
 * be read without hovering.
 *
 * Nothing here recomputes a band. Band two prints the resolver's own sentence and
 * band four prints its own words and reason: a panel that derived its own
 * consequence would be a second opinion about the one thing the product exists to
 * state once.
 */
export function ChangePanel({
  change,
  refusal = null,
  reference = null,
  disposition = null,
  onAccept,
  onRefuse,
}: ChangePanelProps): JSX.Element | null {
  const [local, setLocal] = useState<ChangeDisposition | null>(null);
  // A new change is a new decision: an accepted line from the previous one is not.
  useEffect(() => {
    setLocal(null);
  }, [change]);

  const accept = useCallback(() => {
    if (change === null) return;
    onAccept?.(change);
    setLocal('accepted');
  }, [change, onAccept]);

  const refuse = useCallback(() => {
    if (change === null) return;
    onRefuse?.(change);
    setLocal('refused');
  }, [change, onRefuse]);

  const decided = disposition ?? local;
  const blocked = panelRefusal(change, refusal);

  if (change === null && blocked === null) {
    return null;
  }

  return (
    // The same card every proposal wears: the verb, the subject, the anchor that
    // justifies it, and the refusal when there is one.
    <ProposalCard
      kind="change"
      subject={change?.file ?? 'no file'}
      className="change"
      state={change === null ? 'none' : change.verdict.kind}
      anchor={{
        what: 'the reference this edit came from',
        reference,
      }}
      refusal={blocked === null ? null : { code: 'unreferenced-model-edit', sentence: blocked }}
      actions={
        <>
          <button
            type="button"
            className="change-accept mono"
            onClick={accept}
            disabled={blocked !== null || change === null || decided === 'accepted'}
          >
            accept
          </button>
          <button
            type="button"
            className="change-refuse mono"
            onClick={refuse}
            disabled={change === null || decided === 'refused'}
          >
            refuse
          </button>
        </>
      }
    >
      {change === null ? null : (
        <ol className="change-bands">
          {BANDS.map((band) => (
            <li className="change-band" key={band.id} data-band={band.id} data-emphasis={band.emphasis}>
              <p className="change-band-label mono">
                {/* The number is a reading aid for the eye; the label is what a
                    screen reader should say, so they are not one run of text. */}
                <span className="change-band-index mono" aria-hidden="true">
                  {band.index}
                </span>
                <span className="change-band-name mono">{band.label}</span>
              </p>

              {band.id === 'text' ? (
                <pre className="change-diff mono">
                  {diffLines(change.text).map((line) => (
                    <span
                      className="change-line mono"
                      data-kind={line.kind}
                      key={`${line.kind}-${line.line}-${line.text}`}
                    >
                      <span className="change-sign mono">{SIGN[line.kind]}</span>
                      <span className="change-number mono">{line.line}</span>
                      <span className="change-text mono">{line.text}</span>
                    </span>
                  ))}
                </pre>
              ) : null}

              {band.id === 'composition' ? (
                change.composed.length === 0 ? (
                  <p className="change-empty mono">nothing composes differently</p>
                ) : (
                  <ul className="change-composed">
                    {change.composed.map((move) => (
                      <li
                        className="change-composed-row"
                        key={move.path}
                        data-source={move.source}
                        data-changes-run={move.changesRun ? 'yes' : 'no'}
                      >
                        <span className="change-composed-line mono">{move.sentence}</span>
                      </li>
                    ))}
                  </ul>
                )
              ) : null}

              {band.id === 'vocabulary' ? (
                change.vocabulary.length === 0 ? (
                  <p className="change-empty mono">the vocabulary does not move</p>
                ) : (
                  <ul className="change-consequences">
                    {change.vocabulary.map((sentence) => (
                      <li className="change-consequence" key={sentence}>
                        {sentence}
                      </li>
                    ))}
                  </ul>
                )
              ) : null}

              {band.id === 'verdict' ? (
                <>
                  <p className="change-verdict mono" data-verdict={change.verdict.kind}>
                    {change.verdict.sentence}
                  </p>
                  <p className="change-reason" data-reason>
                    {change.verdict.reason}
                  </p>
                </>
              ) : null}
            </li>
          ))}
        </ol>
      )}

      {decided === null ? null : (
        <p className="change-disposition mono" data-disposition={decided}>
          {dispositionLine(decided, onAccept !== undefined)}
        </p>
      )}
    </ProposalCard>
  );
}
