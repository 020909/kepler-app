import { useCallback, useEffect, useRef, useState, type JSX } from 'react';
import type { AgentCatalogueView, AgentEvent, AgentRunState, AgentCallRecord } from '../../../shared/agent';
import { refusalSentence } from '../../../shared/refusal';
import { openRoot, useKeplerStore } from '@renderer/state/store';
import './agent.css';

/**
 * The agent, on screen with its work.
 *
 * One row per thing it did: what it asked for, what the gate said about the answer, what came back,
 * and how long it took. Prose and calls are different rows rather than different colours of one row,
 * because the question a person has reading this is exactly "was that said or was that done".
 *
 * A run can be stopped at any moment, and the record is not the pane's: after a stop the pane can read
 * the same run back from the ledger, which is the claim that a run that ended early still stands.
 */
type AgentBridge =
  | {
      readonly agentCatalogue?: () => Promise<AgentCatalogueView>;
      readonly agentRun?: (request: { readonly prompt: string; readonly root: string | null }) => Promise<{ readonly id: string }>;
      readonly agentCancel?: (id: string) => Promise<{ readonly stopped: boolean; readonly sentence: string | null }>;
      readonly agentRunRecord?: (id: string) => Promise<{ readonly events: readonly AgentEvent[]; readonly state: AgentRunState } | null>;
      readonly onAgentEvent?: (listener: (event: AgentEvent) => void) => () => void;
    }
  | undefined;

function bridge(): AgentBridge {
  return (typeof window === 'undefined' ? undefined : window.kepler) as AgentBridge;
}

const TERMINAL: ReadonlySet<string> = new Set(['answered', 'capped', 'cancelled', 'failed']);

function gateLabel(call: AgentCallRecord): string {
  if (call.gate === null) return 'not gated';
  if (call.gate.allowed) return `gate allowed · ${call.gate.classification}`;
  return `gate refused · ${call.gate.classification} over ${call.gate.ceiling}`;
}

function preview(text: string | null): string {
  if (text === null) return '';
  return text.length <= 420 ? text : `${text.slice(0, 420)}…`;
}

function CallRow({ call }: { readonly call: AgentCallRecord }): JSX.Element {
  return (
    <li
      className="agent-call"
      data-agent-row={call.id}
      data-agent-kind="call"
      data-agent-tool={call.tool}
      data-agent-outcome={call.outcome}
      data-agent-gate={call.gate === null ? 'none' : call.gate.allowed ? 'allowed' : 'blocked'}
      data-agent-ms={call.ms}
      data-agent-channel={call.channel}
    >
      <div className="agent-call-head">
        <code className="agent-tool">{call.tool}</code>
        <span className="agent-ms">{call.ms} ms</span>
        <span className="agent-gate" data-agent-gate-label={call.gate === null ? 'none' : call.gate.classification}>
          {gateLabel(call)}
        </span>
      </div>
      <div className="agent-args">{JSON.stringify(call.args)}</div>
      <div className="agent-surface">{call.surface}</div>
      <pre className="agent-observed">{preview(call.refusal ?? call.observation)}</pre>
    </li>
  );
}

export function AgentPane(): JSX.Element | null {
  const open = useKeplerStore((state) => state.agentOpen);
  const setOpen = useKeplerStore((state) => state.setAgentOpen);
  const root = useKeplerStore(openRoot);

  const [catalogue, setCatalogue] = useState<AgentCatalogueView | null>(null);
  const [absence, setAbsence] = useState<string | null>(null);
  const [rows, setRows] = useState<readonly AgentEvent[]>([]);
  const [runId, setRunId] = useState<string | null>(null);
  const [state, setState] = useState<AgentRunState | null>(null);
  const [draft, setDraft] = useState('Read the take table of the folder I have open and tell me how many takes are unjudged.');
  const [note, setNote] = useState<string | null>(null);
  /** 'live' while the stream is writing, 'record' once the ledger was read back. */
  const [source, setSource] = useState<'live' | 'record'>('live');
  /** The run a stop is aimed at, read at the instant the event lands rather than captured by a render. */
  const runRef = useRef<string | null>(null);

  useEffect(() => {
    runRef.current = runId;
  }, [runId]);

  useEffect(() => {
    if (!open) return undefined;
    const channel = bridge();
    if (channel?.agentCatalogue === undefined) {
      setAbsence('nothing was read: this build exposes no agent');
      return undefined;
    }
    let live = true;
    void channel
      .agentCatalogue()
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
    if (channel?.onAgentEvent === undefined) return undefined;
    return channel.onAgentEvent((event) => {
      /**
       * The stream is one channel for every run, so a row from a run this pane is not showing is
       * dropped rather than appended: a transcript that mixes two runs is not a transcript.
       */
      if (runRef.current === null || event.runId !== runRef.current) return;
      setRows((current) => [...current, event]);
      if (TERMINAL.has(event.kind)) setState(event.kind as AgentRunState);
    });
  }, [open]);

  const start = useCallback((): void => {
    const channel = bridge();
    if (channel?.agentRun === undefined) return;
    setRows([]);
    setState('running');
    setSource('live');
    setNote(null);
    setRunId(null);
    runRef.current = null;
    void channel
      .agentRun({ prompt: draft, root })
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
    if (channel?.agentCancel === undefined || runId === null) return;
    void channel.agentCancel(runId).then((answer) => {
      if (!answer.stopped && answer.sentence !== null) setNote(answer.sentence);
    });
  }, [runId]);

  /** The record, read back — which is what a stopped run has to be able to do. */
  const readRecord = useCallback((): void => {
    const channel = bridge();
    if (channel?.agentRunRecord === undefined || runId === null) return;
    void channel.agentRunRecord(runId).then((run) => {
      if (run === null) {
        setNote(`the record holds no run ${runId}`);
        return;
      }
      setRows(run.events);
      setState(run.state);
      setSource('record');
    });
  }, [runId]);

  if (!open) return null;

  const running = state === 'running';

  return (
    <div className="agent-scrim">
      <section className="agent" aria-label="Agent" data-agent="pane" data-agent-state={state ?? 'idle'} data-agent-source={source}>
        <header className="agent-head">
          <h2 className="agent-title">Agent</h2>
          <span className="agent-fact" data-agent-provider={catalogue?.provider ?? 'none'}>
            {catalogue === null
              ? 'reading the catalogue'
              : `${catalogue.tools.length} tools · ${catalogue.provider ?? 'no model'} · ceiling ${catalogue.ceiling}`}
          </span>
          <button type="button" className="agent-secondary" onClick={() => setOpen(false)}>
            Close
          </button>
        </header>

        {absence === null ? null : <p className="agent-absence" role="status">{absence}</p>}

        <form
          className="agent-form"
          onSubmit={(event) => {
            event.preventDefault();
            start();
          }}
        >
          <input
            className="agent-prompt"
            aria-label="What the agent should do"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            spellCheck={false}
          />
          <button type="submit" className="agent-primary" disabled={running || draft.trim() === ''} data-agent-action="run">
            Run
          </button>
          <button
            type="button"
            className="agent-stop"
            onClick={stop}
            disabled={!running}
            data-agent-action="stop"
          >
            Stop
          </button>
          <button
            type="button"
            className="agent-secondary"
            onClick={readRecord}
            disabled={runId === null || running}
            data-agent-action="record"
          >
            Read the record
          </button>
        </form>

        {note === null ? null : <p className="agent-note" role="status">{note}</p>}

        <ol className="agent-transcript" data-agent-rows={rows.length}>
          {rows.map((row) =>
            row.kind === 'call' && row.call !== null ? (
              <CallRow key={row.seq} call={row.call} />
            ) : (
              <li
                key={row.seq}
                className={row.kind === 'said' ? 'agent-said' : 'agent-status'}
                data-agent-row={row.seq}
                data-agent-kind={row.kind}
              >
                {row.text}
              </li>
            ),
          )}
        </ol>

        {rows.length === 0 ? (
          <p className="agent-empty">
            Nothing has run yet. A run records every call before it makes it, so the list above is a record rather
            than a log.
          </p>
        ) : null}
      </section>
    </div>
  );
}
