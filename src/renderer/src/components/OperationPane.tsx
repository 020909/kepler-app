import { useCallback, useEffect, useRef, useState, type JSX } from 'react';
import type { TranscriptEntry } from '../../../shared/code';
import { callOf, stateOf, type OperationCatalogueView, type OperationCall, type OperationRun, type OperationRunState } from '../../../shared/operation';
import { refusalSentence } from '../../../shared/refusal';
import { openRoot, useKeplerStore } from '@renderer/state/store';
import './operation.css';

/**
 * The operation surface, on screen with its work.
 *
 * One row per call: what it asked for, what the gate said about the answer, what came back, and how
 * long it took. Prose and calls are different row kinds rather than different colours of one row,
 * because the question a person has reading this is exactly "was that said or was that done".
 *
 * The record is not the pane's: rows arrive live from the same transcript the code surface writes, and
 * after a stop the pane can read the run back from it — which is the claim that a run that ended early
 * still stands.
 */
type OperationBridge =
  | {
      readonly operationCatalogue?: () => Promise<OperationCatalogueView>;
      readonly operationRun?: (request: { readonly prompt: string; readonly root: string | null }) => Promise<{ readonly id: string }>;
      readonly operationCancel?: (id: string) => Promise<{ readonly stopped: boolean; readonly sentence: string | null }>;
      readonly operationRecord?: (id: string) => Promise<OperationRun | null>;
      readonly onOperationEntry?: (listener: (entry: TranscriptEntry) => void) => () => void;
    }
  | undefined;

function bridge(): OperationBridge {
  return (typeof window === 'undefined' ? undefined : window.kepler) as OperationBridge;
}

function gateLabel(call: OperationCall): string {
  if (call.gate === null) return 'not gated';
  if (call.gate.allowed) return `gate allowed · ${call.gate.classification}`;
  return `gate refused · ${call.gate.classification} over ${call.gate.ceiling}`;
}

function preview(text: string | null): string {
  if (text === null) return '';
  return text.length <= 420 ? text : `${text.slice(0, 420)}…`;
}

function CallRow({ call }: { readonly call: OperationCall }): JSX.Element {
  return (
    <li
      className="operation-call"
      data-operation-row={call.id}
      data-operation-kind="call"
      data-operation-tool={call.tool}
      data-operation-outcome={call.outcome}
      data-operation-gate={call.gate === null ? 'none' : call.gate.allowed ? 'allowed' : 'blocked'}
      data-operation-ms={call.ms}
      data-operation-channel={call.channel}
    >
      <div className="operation-call-head">
        <code className="operation-tool">{call.tool}</code>
        <span className="operation-ms">{call.ms} ms</span>
        <span className="operation-gate" data-operation-gate-label={call.gate === null ? 'none' : call.gate.classification}>
          {gateLabel(call)}
        </span>
      </div>
      <div className="operation-args">{JSON.stringify(call.args)}</div>
      <div className="operation-surface">{call.surface}</div>
      <pre className="operation-observed">{preview(call.refusal ?? call.observation)}</pre>
    </li>
  );
}

export function OperationPane(): JSX.Element | null {
  const open = useKeplerStore((state) => state.operationOpen);
  const setOpen = useKeplerStore((state) => state.setOperationOpen);
  const root = useKeplerStore(openRoot);

  const [catalogue, setCatalogue] = useState<OperationCatalogueView | null>(null);
  const [absence, setAbsence] = useState<string | null>(null);
  const [entries, setEntries] = useState<readonly TranscriptEntry[]>([]);
  const [runId, setRunId] = useState<string | null>(null);
  const [state, setState] = useState<OperationRunState | null>(null);
  const [draft, setDraft] = useState('Read the take table of the folder I have open and tell me how many takes are unjudged.');
  const [note, setNote] = useState<string | null>(null);
  /** 'live' while the stream is writing, 'record' once the transcript was read back. */
  const [source, setSource] = useState<'live' | 'record'>('live');
  /** The run a stop is aimed at, read at the instant the entry lands rather than captured by a render. */
  const runRef = useRef<string | null>(null);

  useEffect(() => {
    runRef.current = runId;
  }, [runId]);

  useEffect(() => {
    if (!open) return undefined;
    const channel = bridge();
    if (channel?.operationCatalogue === undefined) {
      setAbsence('nothing was read: this build exposes no operation surface');
      return undefined;
    }
    let live = true;
    void channel
      .operationCatalogue()
      .then((view) => {
        if (live) setCatalogue(view);
      })
      .catch((error: unknown) => {
        if (live) setAbsence(refusalSentence(error));
      });
    return () => {
      live = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const channel = bridge();
    if (channel?.onOperationEntry === undefined) return undefined;
    return channel.onOperationEntry((entry) => {
      /**
       * The stream carries the whole transcript, which two producers write, so a row from another
       * run — or from the code surface — is dropped rather than appended: a transcript that mixes
       * two runs is not a transcript.
       */
      if (runRef.current === null || entry.runId !== runRef.current) return;
      setEntries((current) => [...current, entry]);
      if (entry.kind === 'run-end') setState(stateOf([entry]));
    });
  }, [open]);

  const start = useCallback((): void => {
    const channel = bridge();
    if (channel?.operationRun === undefined) return;
    setEntries([]);
    setState('running');
    setSource('live');
    setNote(null);
    setRunId(null);
    runRef.current = null;
    void channel
      .operationRun({ prompt: draft, root })
      .then((started) => {
        setRunId(started.id);
        runRef.current = started.id;
      })
      .catch((error: unknown) => {
        setState('failed');
        setNote(refusalSentence(error));
      });
  }, [draft, root]);

  const stop = useCallback((): void => {
    const channel = bridge();
    if (channel?.operationCancel === undefined || runId === null) return;
    void channel.operationCancel(runId).then((answer) => {
      if (!answer.stopped && answer.sentence !== null) setNote(answer.sentence);
    });
  }, [runId]);

  /** The record, read back — which is what a stopped run has to be able to do. */
  const readRecord = useCallback((): void => {
    const channel = bridge();
    if (channel?.operationRecord === undefined || runId === null) return;
    void channel.operationRecord(runId).then((run) => {
      if (run === null) {
        setNote(`the record holds no run ${runId}`);
        return;
      }
      setEntries(run.entries);
      setState(run.state);
      setSource('record');
    });
  }, [runId]);

  if (!open) return null;

  const running = state === 'running';

  return (
    <div className="operation-scrim">
      <section className="operation" aria-label="Agent operations" data-operation="pane" data-operation-state={state ?? 'idle'} data-operation-source={source}>
        <header className="operation-head">
          <h2 className="operation-title">Operations</h2>
          <span className="operation-fact" data-operation-provider={catalogue?.provider ?? 'none'}>
            {catalogue === null
              ? 'reading the catalogue'
              : `${catalogue.tools.length} tools · ${catalogue.provider ?? 'no model'} · ceiling ${catalogue.ceiling}`}
          </span>
          <button type="button" className="operation-secondary" onClick={() => setOpen(false)}>
            Close
          </button>
        </header>

        {absence === null ? null : <p className="operation-absence" role="status">{absence}</p>}

        <form
          className="operation-form"
          onSubmit={(event) => {
            event.preventDefault();
            start();
          }}
        >
          <input
            className="operation-prompt"
            aria-label="What the agent should do"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            spellCheck={false}
          />
          <button type="submit" className="operation-primary" disabled={running || draft.trim() === ''} data-operation-action="run">
            Run
          </button>
          <button type="button" className="operation-stop" onClick={stop} disabled={!running} data-operation-action="stop">
            Stop
          </button>
          <button
            type="button"
            className="operation-secondary"
            onClick={readRecord}
            disabled={runId === null || running}
            data-operation-action="record"
          >
            Read the record
          </button>
        </form>

        {note === null ? null : <p className="operation-note" role="status">{note}</p>}

        <ol className="operation-transcript" data-operation-rows={entries.length}>
          {entries.map((entry) => {
            const call = callOf(entry);
            if (call !== null) return <CallRow key={entry.seq} call={call} />;
            const said = entry.kind === 'prose' || entry.kind === 'run-start';
            return (
              <li
                key={entry.seq}
                className={said ? 'operation-said' : 'operation-status'}
                data-operation-row={entry.seq}
                data-operation-kind={entry.kind}
              >
                {entry.say}
              </li>
            );
          })}
        </ol>

        {entries.length === 0 ? (
          <p className="operation-empty">
            Nothing has run yet. A run records every call before it makes it, so the list above is a record rather than a
            log.
          </p>
        ) : null}
      </section>
    </div>
  );
}
