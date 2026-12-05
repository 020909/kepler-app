import { useState, type JSX } from 'react';
import type { DiagnosticsExportView } from '../../../shared/diagnostics.ts';
import { refusalSentence } from '../../../shared/refusal.ts';
import { useKeplerStore } from '@renderer/state/store';
import { Button } from './ui/button';
import { Input } from './ui/input';

export type ReportWriter = (request: { readonly quick: true; readonly note: string; readonly station: string }) => Promise<DiagnosticsExportView>;

/**
 * Beta: Report a problem. One line for what happened, one button. It saves a zip under
 * ~/Kepler Reports (the build, the app's own log with keys redacted and the home folder written as ~,
 * crash reports, and the note) and opens that folder, so a tester can attach it to an email. Nothing
 * is sent anywhere and no dataset or file content goes in.
 */
export function ReportProblem(props: { readonly write?: ReportWriter | undefined }): JSX.Element {
  const station = useKeplerStore((state) => state.station);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<DiagnosticsExportView | null>(null);
  const write = props.write;

  return (
    <div className="cred-diagnostics" data-report-problem>
      <form
        className="cred-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (write === undefined || busy) return;
          setBusy(true);
          void write({ quick: true, note, station })
            .then((written) => setAnswer(written))
            .catch((error: unknown) => setAnswer({ ok: false, path: null, bytes: 0, entries: [], sentence: `no report was saved: ${refusalSentence(error)}` }))
            .finally(() => setBusy(false));
        }}
      >
        <Input
          aria-label="What happened"
          data-report-note
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="What happened?"
          spellCheck
        />
        <Button type="submit" size="sm" data-report-save disabled={busy || write === undefined}>
          {busy ? 'Saving…' : 'Save report'}
        </Button>
      </form>
      {answer === null ? (
        <p className="cred-sentence" title="The build, Kepler's own log with keys removed, crash reports and your note. No datasets, no file contents. Nothing is sent.">
          Saved to Kepler Reports in your home folder; nothing is sent.
        </p>
      ) : (
        <p className="cred-sentence" data-report-saved={answer.ok ? 'written' : 'failed'} role="status" title={answer.sentence}>
          {answer.ok ? 'Saved to Kepler Reports · attach the zip to your email' : answer.sentence}
        </p>
      )}
    </div>
  );
}
