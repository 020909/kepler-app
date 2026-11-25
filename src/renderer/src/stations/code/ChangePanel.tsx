import { useCallback, useEffect, useState, type JSX } from 'react';
import { renderChange } from '../../../../shared/config';
import {
  BANDS,
  VERDICT_WORDS,
  dispositionLine,
  referenceLine,
  unitRefusal,
  type ChangeDisposition,
  type ChangeUnit,
} from './change';

export interface ChangePanelProps {
  readonly unit: ChangeUnit | null;
  readonly disposition?: ChangeDisposition | null;
  /**
   * Applies the text and resolves once the file is written. When it is absent the
   * build has no apply path, and an acceptance is a preview that says so.
   */
  readonly onAccept?: (unit: ChangeUnit) => void;
  /**
   * Refuses. Nothing is stored for a refusal: not a diff fragment, not a proposal,
   * not a disposition the next surface could read as a decision.
   */
  readonly onRefuse?: (unit: ChangeUnit) => void;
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
 * Band two is the emphasised one because it is the band that says where a value
 * actually came from rather than what a file says, and band four is words rather
 * than a colour, so a change that would fail at load can be read without hovering.
 *
 * A refusal is not a smaller acceptance: the file is untouched and nothing about
 * the change is kept, which is why the refusal button's only effect is the line
 * that says so.
 */
export function ChangePanel({
  unit,
  disposition = null,
  onAccept,
  onRefuse,
}: ChangePanelProps): JSX.Element | null {
  const [local, setLocal] = useState<ChangeDisposition | null>(null);
  // A new unit is a new decision: an accepted line from the previous one is not.
  useEffect(() => {
    setLocal(null);
  }, [unit]);

  const accept = useCallback(() => {
    if (unit === null) return;
    onAccept?.(unit);
    setLocal('accepted');
  }, [onAccept, unit]);

  const refuse = useCallback(() => {
    if (unit === null) return;
    onRefuse?.(unit);
    setLocal('refused');
  }, [onRefuse, unit]);

  if (unit === null) {
    return null;
  }

  const refusal = unitRefusal(unit);
  const decided = disposition ?? local;

  return (
    <section
      className="change"
      data-change={unit.verdict}
      data-change-state={refusal === null ? 'ready' : 'refused'}
      aria-label="The composed change"
    >
      <header className="change-head">
        <p className="change-file mono">{unit.file}</p>
        <p className="change-reference mono">{referenceLine(unit)}</p>
      </header>

      <ol className="change-bands">
        {BANDS.map((band) => (
          <li
            className="change-band"
            key={band.id}
            data-band={band.id}
            data-emphasis={band.emphasis}
          >
            <p className="change-band-label mono">
              {/* The number is a reading aid for the eye; the label is what a
                  screen reader should say, so they are not one run of text. */}
              <span className="change-band-index mono" aria-hidden="true">
                {band.index}
              </span>
              <span className="change-band-name mono">{band.label}</span>
            </p>
            {band.id === 'diff' ? (
              <pre className="change-diff mono">
                {unit.diff.map((line) => (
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
              unit.composition.length === 0 ? (
                <p className="change-empty mono">nothing composes differently</p>
              ) : (
                <ul className="change-composed">
                  {unit.composition.map((entry) => (
                    <li className="change-composed-row" key={entry.path} data-source={entry.source}>
                      <span className="change-composed-line mono">{renderChange(entry)}</span>
                    </li>
                  ))}
                </ul>
              )
            ) : null}

            {band.id === 'consequences' ? (
              <ul className="change-consequences">
                {unit.consequences.map((sentence) => (
                  <li className="change-consequence" key={sentence}>
                    {sentence}
                  </li>
                ))}
              </ul>
            ) : null}

            {band.id === 'verdict' ? (
              <>
                <p className="change-verdict mono" data-verdict={unit.verdict}>
                  {VERDICT_WORDS[unit.verdict]}
                </p>
                <p className="change-reason" data-reason>
                  {unit.reason}
                </p>
              </>
            ) : null}
          </li>
        ))}
      </ol>

      {refusal === null ? null : (
        <p className="change-refused" role="alert">
          {refusal}
        </p>
      )}

      {decided === null ? null : (
        <p className="change-disposition mono" data-disposition={decided}>
          {dispositionLine(decided, onAccept !== undefined)}
        </p>
      )}

      <div className="change-actions">
        <button
          type="button"
          className="change-accept mono"
          onClick={accept}
          disabled={refusal !== null || decided === 'accepted'}
        >
          accept
        </button>
        <button
          type="button"
          className="change-refuse mono"
          onClick={refuse}
          disabled={decided === 'refused'}
        >
          refuse
        </button>
      </div>
    </section>
  );
}
