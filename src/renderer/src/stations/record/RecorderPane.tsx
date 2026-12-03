import { useCallback, useEffect, useState, type JSX, type RefObject } from 'react';
import { DISCARD_REASONS, discardLine, isDiscardReason, type DiscardReason, type RecorderView } from '../../../../shared/recorder';
import { refusalSentence } from '../../../../shared/refusal';

/** The three gestures, handed to the Record layer so it can put them on its own one listener. */
export interface RecorderApi {
  start(): void;
  keep(): void;
  discard(): void;
}

/**
 * The recorder's pane, and the three keys that drive it.
 *
 * A recorder you cannot drive while both hands are busy is not a recorder. So the whole surface is
 * three keys — `S` starts a take, `K` keeps it, `D` discards it — and the pane shows the three facts
 * a person at an arm asks for between those keys: how many frames, how long on the source's own
 * clock, and whether the success predicate has fired.
 *
 * The keys are not this component's to install. The Record station already holds one keydown
 * listener for the whole layer, installed once and reading its handlers from refs — a rule this
 * build learned the hard way, four times, on four surfaces. A second listener here would be a second
 * owner of the keyboard on one screen, so the pane hands its three gestures up through `api` and the
 * layer dispatches them.
 */
export function RecorderPane({ api }: { readonly api?: RefObject<RecorderApi | null> }): JSX.Element {
  const [view, setView] = useState<RecorderView | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState<DiscardReason>('operator-discarded');
  const [sessions, setSessions] = useState<number | null>(null);

  const bridge = typeof window === 'undefined' ? undefined : window.kepler;

  const refresh = useCallback(async () => {
    if (bridge?.recorderView === undefined) return;
    try {
      const answer = await bridge.recorderView();
      if (answer.ok) {
        setView(answer.view);
        setRefusal(null);
      }
    } catch (error) {
      setRefusal(refusalSentence(error));
    }
  }, [bridge]);

  /** One gesture, one answer: every call returns the pane's whole state rather than a delta. */
  const run = useCallback(
    async (action: 'start' | 'keep' | 'discard') => {
      if (bridge === undefined) {
        setRefusal('this window has no bridge to the recorder');
        return;
      }
      setBusy(true);
      try {
        const answer =
          action === 'start'
            ? view === null
              ? await bridge.recorderOpen().then(async (opened) => (opened.ok ? bridge.recorderStart() : opened))
              : await bridge.recorderStart()
            : action === 'keep'
              ? await bridge.recorderKeep()
              : await bridge.recorderDiscard(reason);
        if (answer.ok) {
          setView(answer.view);
          setRefusal(null);
        } else {
          setRefusal(answer.refusal);
        }
      } catch (error) {
        setRefusal(refusalSentence(error));
      } finally {
        setBusy(false);
      }
    },
    [bridge, reason, view],
  );

  // The three gestures, exposed to the layer's own listener. Written after every render, so the
  // handler holds the phase the pane is actually in rather than the one it was first drawn with.
  useEffect(() => {
    if (api === undefined) return;
    api.current = {
      start: () => void run('start'),
      keep: () => void run('keep'),
      discard: () => void run('discard'),
    };
  }, [api, run]);

  // While a take is running the pane polls, because the frame count is the thing a person watches.
  const recording = view?.phase === 'recording';
  useEffect(() => {
    if (!recording) return;
    const timer = setInterval(() => void refresh(), 250);
    return () => clearInterval(timer);
  }, [recording, refresh]);

  useEffect(() => {
    void refresh();
    if (bridge?.recorderSessions !== undefined) {
      bridge
        .recorderSessions()
        .then((rows) => setSessions(rows.length))
        .catch(() => setSessions(null));
    }
  }, [bridge, refresh]);

  const takes = view?.takes ?? [];
  const discarded = discardLine(takes);

  return (
    <section className="recorder" data-recorder={view?.phase ?? 'closed'} aria-label="recorder">
      <p className="recorder-line" data-recorder-line>
        {view === null ? 'No session open' : view.line}
      </p>
      {view === null ? (
        <p className="recorder-totals recorder-howto" data-recorder-totals title="Press S to open a session, then S again to start a take">
          <kbd className="recorder-kbd">S</kbd>
          <span>Open</span>
          <kbd className="recorder-kbd">S</kbd>
          <span>Take</span>
        </p>
      ) : (
        <p className="recorder-totals" data-recorder-totals>
          {view.totals}
        </p>
      )}
      {takes.length === 0 ? null : (
        <p className="recorder-discards" data-recorder-discards>
          {discarded}
        </p>
      )}
      <div className="recorder-keys">
        <button type="button" className="recorder-key" onClick={() => void run('start')} disabled={busy || recording}>
          <span className="recorder-key-cap">S</span> Start
        </button>
        <button type="button" className="recorder-key" onClick={() => void run('keep')} disabled={busy || !recording}>
          <span className="recorder-key-cap">K</span> Keep
        </button>
        <button type="button" className="recorder-key" onClick={() => void run('discard')} disabled={busy || !recording}>
          <span className="recorder-key-cap">D</span> Discard
        </button>
        <label className="recorder-reason" data-session={view === null ? 'closed' : 'open'}>
          Why
          <select
            value={reason}
            onChange={(event) => setReason(isDiscardReason(event.target.value) ? event.target.value : 'operator-discarded')}
          >
            {DISCARD_REASONS.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
        </label>
        {sessions === null ? null : (
          <span className="recorder-sessions" data-recorder-sessions>
            {sessions === 0 ? 'no session written yet' : `${sessions} ${sessions === 1 ? 'session' : 'sessions'} on disk`}
          </span>
        )}
      </div>
      {refusal === null ? null : (
        <p className="recorder-refusal" role="alert" data-recorder-refusal>
          {refusal}
        </p>
      )}
    </section>
  );
}
