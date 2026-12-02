import { useState, type JSX } from 'react';
import { refusalSentence } from '../../../shared/refusal.ts';

/**
 * The feedback preview: what will be sent, before it is sent, and nothing hidden in between.
 *
 * The text on screen is the text in the mail. `prepareFeedback` builds one string and returns it as
 * both `preview` and the body of the `mailto:`, so the preview cannot describe a report that differs
 * from the one a person hands to their mail client. This component does not send anything: it opens
 * the mail client the person already uses, and pressing send there is the step that sends.
 */
export interface FeedbackProbe {
  readonly prepare?: () => Promise<{ readonly preview: string; readonly mailto: string | null; readonly sentence: string }>;
  /** Where a mail URL is handed to the machine. Injected so a test does not open a mail client. */
  readonly open?: (mailto: string) => void;
  /** The Help menu's door, on the same contract as the update probe's. */
  readonly onOpen?: (listener: () => void) => () => void;
}

export function FeedbackPanel(props: { readonly probe?: FeedbackProbe | undefined }): JSX.Element {
  const probe = props.probe;
  const [bundle, setBundle] = useState<{ readonly preview: string; readonly mailto: string | null; readonly sentence: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const preview = (): void => {
    const prepare = probe?.prepare;
    if (prepare === undefined) return;
    setError(null);
    void prepare()
      .then((result) => setBundle(result))
      .catch((thrown: unknown) => setError(`the report could not be built: ${refusalSentence(thrown)}`));
  };

  if (probe?.prepare === undefined) {
    return (
      <div className="settings-check" data-settings-feedback>
        <p className="settings-note" data-settings-feedback-unavailable>
          This build has no feedback channel, so nothing can be prepared here.
        </p>
      </div>
    );
  }

  return (
    <div className="settings-check" data-settings-feedback>
      <button type="button" className="settings-row-action" data-settings-preview-feedback onClick={preview}>
        Preview feedback
      </button>
      {error === null ? null : <p className="settings-check-line" data-settings-feedback-error role="alert">{error}</p>}
      {bundle === null ? null : (
        <>
          <pre className="settings-feedback-preview" data-settings-feedback-preview>{bundle.preview}</pre>
          <p className="settings-note" data-settings-feedback-sentence>{bundle.sentence}</p>
          <button
            type="button"
            className="settings-row-action"
            data-settings-send-feedback
            disabled={bundle.mailto === null}
            onClick={() => {
              if (bundle.mailto === null) return;
              probe.open?.(bundle.mailto);
            }}
          >
            Open it in your mail client
          </button>
        </>
      )}
    </div>
  );
}
