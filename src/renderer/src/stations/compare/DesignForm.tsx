import { useState, type JSX } from 'react';
import { refusalSentence } from '../../../../shared/refusal';
import type { DesignRecord } from '../../../../shared/design';
import { NESTINGS, UNITS, pluralOf, type NestingName, type UnitName } from '../../../../shared/design';
import { EMPTY_DESIGN, designDraftLine, designFrom, designRefusal, sampleRefFor, type DesignDraft } from './design-draft';

export interface DesignFormProps {
  /** The folder whose initial states this design is about. Null when no dataset is open. */
  readonly root: string | null;
  /**
   * How many states the sample holds, which becomes `paired on N states` on the card.
   *
   * Null when nothing has read the sample: a design written without it would print a line about a
   * sample it was never written against, so the form refuses instead.
   */
  readonly sampleCount: number | null;
  /** Called with the record the book returned, so the block beside it reads the frozen design. */
  readonly onWritten: (record: DesignRecord) => void;
}

/**
 * Writing the design of the number, which nothing in the window could do before.
 *
 * The eight fields are the eight the record freezes. The book refuses a second, different design for
 * the same sample — that refusal is the feature, so this form prints it rather than working around
 * it — and a design written here is what the card above the number reads back.
 *
 * The unit and the nesting start blank rather than pre-filled. A run's independence is the claim
 * every interval on this number will rest on, and a form that chose it for the person would be
 * making that claim in a dropdown's default.
 */
export function DesignForm({ root, sampleCount, onWritten }: DesignFormProps): JSX.Element {
  const [draft, setDraft] = useState<DesignDraft>(EMPTY_DESIGN);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);

  const patch = (next: Partial<DesignDraft>): void => {
    setDraft((current) => ({ ...current, ...next }));
    setRefusal(null);
  };

  const write = (): void => {
    const why = designRefusal(draft);
    if (why !== null) {
      setRefusal(why);
      return;
    }
    if (root === null) {
      setRefusal('no dataset is open, so there are no initial states for a design to be about');
      return;
    }
    if (typeof sampleCount !== 'number') {
      setRefusal('this design would be written over a sample nothing has read, and `paired on N states` is one of its six fields');
      return;
    }
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (bridge === undefined || typeof bridge.recordDesign !== 'function') {
      setRefusal('this build exposes no channel to write a design');
      return;
    }
    const design = designFrom(draft, sampleRefFor(root));
    if (design === null) {
      setRefusal('this draft could not be read as a design');
      return;
    }
    setWriting(true);
    void bridge
      .recordDesign({ design, sampleCount })
      .then((record) => {
        setWriting(false);
        onWritten(record);
      })
      .catch((error: unknown) => {
        setWriting(false);
        setRefusal(refusalSentence(error));
      });
  };

  return (
    <section className="design-form" data-design-form={designRefusal(draft) === null ? 'ready' : 'draft'} aria-label="Write the design">
      <p className="design-form-title mono">The design of this number</p>
      <div className="design-form-fields">
        <label className="design-form-field">
          <span className="design-form-label mono">pairing</span>
          <select
            className="design-form-input"
            data-design-field="pairing"
            value={draft.pairing}
            onChange={(event) => patch({ pairing: event.target.value as DesignDraft['pairing'] })}
          >
            <option value="paired">paired</option>
            <option value="unpaired">unpaired</option>
            <option value="single-arm">single arm</option>
          </select>
        </label>
        <label className="design-form-field">
          <span className="design-form-label mono">episodes an arm</span>
          <input
            className="design-form-input mono"
            data-design-field="perArm"
            value={draft.perArm}
            onChange={(event) => patch({ perArm: event.target.value })}
            spellCheck={false}
          />
        </label>
        <label className="design-form-field">
          <span className="design-form-label mono">statistic</span>
          <input
            className="design-form-input mono"
            data-design-field="statistic"
            value={draft.statistic}
            onChange={(event) => patch({ statistic: event.target.value })}
            spellCheck={false}
          />
        </label>
        <label className="design-form-field">
          <span className="design-form-label mono">resolves, in points</span>
          <input
            className="design-form-input mono"
            data-design-field="resolves"
            value={draft.resolvesPoints}
            onChange={(event) => patch({ resolvesPoints: event.target.value })}
            spellCheck={false}
          />
        </label>
        <label className="design-form-field">
          <span className="design-form-label mono">one independent observation</span>
          <select
            className="design-form-input"
            data-design-field="unit"
            value={draft.unit}
            onChange={(event) => patch({ unit: event.target.value as UnitName | '' })}
          >
            <option value="">not chosen</option>
            {UNITS.map((unit) => (
              <option key={unit} value={unit}>
                {pluralOf(unit)}
              </option>
            ))}
          </select>
        </label>
        <label className="design-form-field">
          <span className="design-form-label mono">nested in</span>
          <select
            className="design-form-input"
            data-design-field="nesting"
            value={draft.nesting}
            onChange={(event) => patch({ nesting: event.target.value as NestingName | '' })}
          >
            <option value="">not chosen</option>
            {NESTINGS.map((nesting) => (
              <option key={nesting} value={nesting}>
                {pluralOf(nesting)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="design-form-field">
        <span className="design-form-label mono">strata, one per line as a name and its levels</span>
        <textarea
          className="design-form-strata mono"
          data-design-field="strata"
          rows={2}
          value={draft.strata}
          onChange={(event) => patch({ strata: event.target.value })}
          spellCheck={false}
        />
      </label>
      <div className="design-form-acts">
        <button type="button" className="design-form-write" data-design-write onClick={write} data-writing={writing ? 'yes' : 'no'}>
          {writing ? 'writing…' : 'write the design'}
        </button>
        <span className="design-form-line mono" data-design-line>
          {designDraftLine(draft)}
        </span>
      </div>
      {refusal === null ? null : (
        <p className="design-form-refusal mono" data-design-refusal>
          {refusal}
        </p>
      )}
    </section>
  );
}
