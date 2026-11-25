import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { useBeatReady } from '@renderer/state/beats';
import { COPY_CARD_EVENT } from '@renderer/state/keys';
import { handoffMarkdown, intervalLine, type HandoffInput } from './handoff';

export interface HandoffCardProps {
  readonly input: HandoffInput;
  /** Called with the Markdown on `Cmd C`, so a person can paste it into their own Slack. */
  readonly onCopy?: (markdown: string) => void;
}

/**
 * The handoff card: what crosses to another person.
 *
 * Four things and nothing else. The reference set as a path, the intervals with
 * their sample sizes, the three worst episodes with frame numbers, and one text
 * box. The box is styled as the odd thing out, because it is: every other value on
 * this surface was measured, and only this one is a person talking.
 */
export function HandoffCard({ input, onCopy }: HandoffCardProps): JSX.Element {
  const [note, setNote] = useState(input.note);
  const [copied, setCopied] = useState(false);
  const source = useRef<HTMLTextAreaElement>(null);

  const filled: HandoffInput = useMemo(() => ({ ...input, note }), [input, note]);
  const markdown = useMemo(() => handoffMarkdown(filled), [filled]);

  useBeatReady('handoff', input.intervals.length > 0 && input.episodes.length > 0);

  const copy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(markdown);
    } catch {
      // An offscreen or unpermitted window has no clipboard API. The textarea
      // below already holds the same bytes, so a selection plus the legacy copy
      // is the fallback; a window with neither still reports the text it composed
      // rather than pretending the clipboard took it.
      try {
        source.current?.select();
        document.execCommand('copy');
      } catch {
        // Nothing else to try: the Markdown is on screen and in the callback.
      }
    }
    setCopied(true);
    onCopy?.(markdown);
  }, [markdown, onCopy]);

  // `Cmd C` arrives from the keymap and copies the card rather than whatever text
  // is under the cursor: the card is the thing the demo hands a person to paste.
  useEffect(() => {
    const onCopyKey = (): void => void copy();
    window.addEventListener(COPY_CARD_EVENT, onCopyKey);
    return () => window.removeEventListener(COPY_CARD_EVENT, onCopyKey);
  }, [copy]);

  return (
    <section className="handoff" data-handoff="card" aria-label="Handoff">
      <header className="handoff-head">
        <p className="handoff-label mono">reference set</p>
        <p className="handoff-root mono">{input.referenceRoot}</p>
      </header>

      <div className="handoff-block">
        <p className="handoff-label mono">what was measured</p>
        <ul className="handoff-intervals">
          {input.intervals.map((interval) => (
            <li className="handoff-interval mono" key={interval.label}>
              <span className="handoff-interval-label">{interval.label}</span>
              <span className="handoff-interval-line">{intervalLine(interval)}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="handoff-block">
        <p className="handoff-label mono">worst episodes</p>
        <ul className="handoff-episodes">
          {input.episodes.map((episode) => (
            <li className="handoff-episode mono" key={episode.episode}>
              <span className="handoff-where">{episode.where}</span>
              <span className="handoff-check">{episode.check}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* The only free prose in the product, and it looks like it. */}
      <div className="handoff-block handoff-prose">
        <p className="handoff-label mono">your words, and the only place for them</p>
        <textarea
          className="handoff-note"
          value={note}
          rows={3}
          placeholder="what someone else needs to know that the numbers do not say"
          onChange={(event) => setNote(event.target.value)}
        />
      </div>

      <div className="handoff-actions">
        <button type="button" className="handoff-copy mono" onClick={() => void copy()}>
          {copied ? 'copied as Markdown' : 'Cmd C \u00b7 copy as Markdown'}
        </button>
        <span className="handoff-bytes mono" data-markdown-bytes={markdown.length}>
          {`${markdown.length} bytes of Markdown`}
        </span>
      </div>

      <textarea
        ref={source}
        className="handoff-source mono"
        aria-hidden="true"
        tabIndex={-1}
        readOnly
        value={markdown}
      />
    </section>
  );
}
