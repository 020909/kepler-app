import { useState, type JSX } from 'react';
import { refusalSentence } from '../../../../shared/refusal';
import type { ComposedChange } from '../../../../shared/change';
import type { Bill } from '../../../../shared/bill';
import { EMPTY_COMPOSE, composeLine, composeRefusal, composeRequest, effectPointsOf, type ComposeDraft } from './compose';

export interface ChangeComposerProps {
  /** The folder the window has open, when it has one: a config is read from inside it. */
  readonly root: string | null;
  /** Episodes in the dataset the launch would read, when the window knows: absent prices as unknown. */
  readonly datasetEpisodes?: number | null;
  /**
   * Called with the resolver's answer, or with the sentence it refused in. The station owns the
   * call so that the bill and the card beside it read from one composition rather than two.
   */
  readonly onCompose: (
    result:
      | { change: ComposedChange; bill: Bill | null; draft: ComposeDraft }
      | { refusal: string; draft: ComposeDraft },
  ) => void;
  /** The draft a capture starts from, so a frame can show the fields filled. */
  readonly initial?: ComposeDraft;
}

/**
 * Composing a change from the window: the file, the text it would leave, who wrote it.
 *
 * This is the way in that was missing. The four bands are the resolver's (`window.kepler.change`),
 * and this panel's only jobs are to hand it a real file and the text the edit would leave, and to
 * say who wrote it — because a model's proposal without the line it read is a proposal nobody can
 * check.
 *
 * `load the file` reads the text through the bridge, bounded to the folder the window has open, so
 * a person edits what is actually there instead of retyping a config from memory. When there is no
 * folder open, the field says so rather than offering a button that cannot work.
 */
export function ChangeComposer({
  root,
  datasetEpisodes = null,
  onCompose,
  initial = EMPTY_COMPOSE,
}: ChangeComposerProps): JSX.Element {
  const [draft, setDraft] = useState<ComposeDraft>(initial);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  /** What the loaded file said about itself, so the panel prints bytes rather than silence. */
  const [loaded, setLoaded] = useState<{ bytes: number; lines: number } | null>(null);
  const [composing, setComposing] = useState(false);

  const patch = (next: Partial<ComposeDraft>): void => {
    setDraft((current) => ({ ...current, ...next }));
    setRefusal(null);
  };

  /**
   * Read the config a person named.
   *
   * The file has to be inside the folder this window has open: the channel behind this reads a path
   * it is given, so the bound is stated here as well, before anything is asked for, because a
   * composer that loads `/etc/passwd` because a field said so is a composer nobody should ship.
   */
  const load = (): void => {
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (bridge === undefined || typeof bridge.changeDraft !== 'function') {
      setRefusal('this build exposes no channel to read a config file');
      return;
    }
    const named = draft.file.trim();
    if (root === null) {
      setRefusal('no folder is open, so there is no config to load: open the folder a run trained in first');
      return;
    }
    const absolute = named.startsWith('/') ? named : `${root.replace(/\/$/, '')}/${named}`;
    if (absolute !== root && !absolute.startsWith(`${root.replace(/\/$/, '')}/`)) {
      setRefusal(
        `${named} is outside the folder this window has open, so it is not read: a config is loaded from the folder the numbers beside it came from`,
      );
      return;
    }
    setLoading(true);
    void bridge
      .changeDraft({ file: absolute })
      .then((read) => {
        setLoading(false);
        setLoaded({ bytes: read.bytes, lines: read.lines });
        patch({ after: read.text });
      })
      .catch((error: unknown) => {
        setLoading(false);
        setRefusal(refusalSentence(error));
      });
  };

  const compose = (): void => {
    const why = composeRefusal(draft);
    if (why !== null) {
      setRefusal(why);
      return;
    }
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (bridge === undefined || typeof bridge.changePrice !== 'function') {
      setRefusal('this build exposes no channel to compose and price a change');
      return;
    }
    const effect = effectPointsOf(draft);

    if (effect === null || root === null) {
      setRefusal('no folder is open, so there is no history to price this change against');
      return;
    }
    setComposing(true);
    setRefusal(null);
    // One call composes the change and prices it over the folder's own attempts, so the bands and
    // the bill beside them are about the same edit rather than two edits that look alike.
    void bridge
      .changePrice({
        change: composeRequest(draft),
        root,
        effectPoints: effect,
        datasetEpisodes: datasetEpisodes ?? null,
      })
      .then((priced) => {
        setComposing(false);
        onCompose({ change: priced.change, bill: priced.bill, draft });
      })
      .catch((error: unknown) => {
        setComposing(false);
        const sentence = refusalSentence(error);
        setRefusal(sentence);
        onCompose({ refusal: sentence, draft });
      });
  };

  const effect = effectPointsOf(draft);


  return (
    <section className="compose" data-compose={composeRefusal(draft) === null ? 'ready' : 'draft'} aria-label="Compose a change">
      <p className="compose-title mono">Compose a change</p>

      <div className="compose-fields">
        <label className="compose-field">
          <span className="compose-label mono">the file</span>
          <input
            className="compose-input mono"
            data-compose-field="file"
            value={draft.file}
            placeholder={root === null ? 'open a folder first' : 'config/real_pusht_image.yaml'}
            onChange={(event) => patch({ file: event.target.value })}
            spellCheck={false}
          />
        </label>
        <label className="compose-field compose-narrow">
          <span className="compose-label mono">the effect, in points</span>
          <input
            className="compose-input mono"
            data-compose-field="effect"
            value={draft.effectPoints}
            onChange={(event) => patch({ effectPoints: event.target.value })}
            spellCheck={false}
          />
        </label>
        <label className="compose-field">
          <span className="compose-label mono">the launch overrides</span>
          <input
            className="compose-input mono"
            data-compose-field="cli"
            value={draft.cli}
            placeholder="--batch_size 32"
            onChange={(event) => patch({ cli: event.target.value })}
            spellCheck={false}
          />
        </label>
        <label className="compose-field">
          <span className="compose-label mono">who wrote it</span>
          <select
            className="compose-input"
            data-compose-field="author"
            value={draft.author}
            onChange={(event) => patch({ author: event.target.value as ComposeDraft['author'] })}
          >
            <option value="human">you</option>
            <option value="model">a model, citing where it read it</option>
          </select>
        </label>
        {draft.author === 'model' ? (
          <label className="compose-field">
            <span className="compose-label mono">what it read</span>
            <input
              className="compose-input mono"
              data-compose-field="reference"
              value={draft.reference}
              placeholder="log/2025-11-25/14-02-11_pusht_image.log:41"
              onChange={(event) => patch({ reference: event.target.value })}
              spellCheck={false}
            />
          </label>
        ) : null}
      </div>

      <label className="compose-field">
        <span className="compose-label mono">the file as the edit would leave it</span>
        <textarea
          className="compose-after mono"
          data-compose-field="after"
          value={draft.after}
          rows={8}
          placeholder="load the file, then change the line you mean"
          onChange={(event) => patch({ after: event.target.value })}
          spellCheck={false}
        />
      </label>

      <div className="compose-acts">
        <button type="button" className="compose-load mono" data-compose-load onClick={load} data-loading={loading ? 'yes' : 'no'}>
          {loading ? 'loading…' : 'load the file'}
        </button>
        <button type="button" className="compose-go" data-compose-go onClick={compose} data-composing={composing ? 'yes' : 'no'}>
          {composing ? 'composing…' : 'compose it'}
        </button>
        <span className="compose-line mono" data-compose-line>
          {draft.file.trim() === ''
            ? 'nothing to compose yet'
            : `${composeLine(draft)}${effect === null ? '' : ` · looking for ${effect} points`}${
                loaded === null ? '' : ` · ${loaded.bytes} bytes, ${loaded.lines} lines loaded`
              }`}
        </span>
      </div>

      {refusal === null ? null : (
        <p className="compose-refusal mono" data-compose-refusal>
          {refusal}
        </p>
      )}
    </section>
  );
}
