import { useCallback, useEffect, useRef, useState, type JSX } from 'react';
import { ArrowUp, Check, Copy, FileText, FolderOpen, PencilLine, Plug, Search as SearchIcon, SquareTerminal, Wrench, X } from 'lucide-react';
import type { TranscriptEntry } from '../../../shared/code';
import {
  OPERATION_ROLE_IDS,
  OPERATION_ROLE_TITLES,
  callOf,
  laneResultsOf,
  provenanceOf,
  stateOf,
  type OperationCatalogueView,
  type OperationCall,
  type OperationRoleId,
  type OperationRun,
  type OperationRunState,
  type ProvenanceVerdict,
} from '../../../shared/operation';
import { CLOUD_MODELS_COMING_SOON } from '../../../shared/coming-soon';
import { refusalSentence } from '../../../shared/refusal';
import { callsOf, proposedOf } from './agent-panes';
import { openRoot, useKeplerStore } from '@renderer/state/store';
import { AGENT_ASK, AGENT_INVESTIGATE, AGENT_STOP } from '@renderer/state/loop-actions';
import { useLoopRun } from '@renderer/state/loop-run';
import { ModelRow } from './ModelRow';
import { ModelSetupCard } from './ModelSetupCard';
import { useAgentActivity } from '@renderer/state/agent-activity';
import './operation.css';
import { useSettingValue } from '@renderer/state/appearance';
import type { OperationAskView } from '../../../shared/bridge';
import { PlanArtifact } from './PlanArtifact';
import { PROMPT_TOO_LONG, promptTooLong } from '../../../shared/prompt-limit';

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
      readonly operationRun?: (request: {
        readonly prompt: string;
        readonly root: string | null;
        readonly history?: readonly { readonly prompt: string; readonly answer: string }[];
        readonly mode?: 'agent' | 'plan';
        readonly compact?: boolean;
        readonly rules?: boolean;
        readonly approvals?: 'ask' | 'auto';
      }) => Promise<{ readonly id: string }>;
      readonly onOperationAsk?: (listener: (ask: OperationAskView) => void) => () => void;
      readonly operationAnswer?: (request: { readonly askId: string; readonly allow: boolean }) => Promise<boolean>;
      readonly operationInvestigate?: (request: {
        readonly prompt: string;
        readonly root: string | null;
        readonly roles: readonly OperationRoleId[];
        readonly parallel?: boolean;
        readonly history?: readonly { readonly prompt: string; readonly answer: string }[];
        readonly approvals?: 'ask' | 'auto';
      }) => Promise<{ readonly id: string }>;
      readonly operationCancelLane?: (request: { readonly id: string; readonly index: number }) => Promise<{ readonly stopped: boolean; readonly sentence: string | null }>;
      readonly operationCancel?: (id: string) => Promise<{ readonly stopped: boolean; readonly sentence: string | null }>;
      readonly operationRecord?: (id: string) => Promise<OperationRun | null>;
      readonly onOperationEntry?: (listener: (entry: TranscriptEntry) => void) => () => void;
      readonly onOperationDelta?: (listener: (delta: { readonly runId: string | null; readonly text: string }) => void) => () => void;
      readonly onOperationThinking?: (listener: (delta: { readonly runId: string | null; readonly text: string }) => void) => () => void;
    }
  | undefined;

/** One lane on screen: its plan, its live state, its own record, and what it answered. */
interface LaneView {
  readonly index: number;
  readonly role: OperationRoleId;
  readonly state: OperationRunState | 'waiting';
  readonly runId: string;
  readonly calls: number;
  readonly answer: string;
  readonly entries: readonly TranscriptEntry[];
  readonly verdict: ProvenanceVerdict | null;
}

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

function CallRow({ call, toolClass }: { readonly call: OperationCall; readonly toolClass: string | null }): JSX.Element {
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
        {toolClass === null ? null : (
          <span className="operation-class" data-operation-class={toolClass}>
            {toolClass}
          </span>
        )}
        <span className="operation-ms">{call.ms} ms</span>
        <span className="operation-gate" data-operation-gate-label={call.gate === null ? 'none' : call.gate.classification}>
          {gateLabel(call)}
        </span>
      </div>
      <p className="operation-observed">{preview(call.refusal ?? call.observation)}</p>
      <details className="operation-call-more">
        <summary>arguments</summary>
        <div className="operation-args">{JSON.stringify(call.args)}</div>
        <div className="operation-surface">{call.surface}</div>
      </details>
    </li>
  );
}

/** A tool call as a line of work, the way Cursor's thread prints one: an icon, a verb, the target, the time. */
const CALL_VERBS: readonly (readonly [RegExp, string, typeof FileText])[] = [
  [/read|open|cat/i, 'Read', FileText],
  [/list|tree|ls/i, 'Listed', FolderOpen],
  [/search|grep|find|query/i, 'Searched', SearchIcon],
  [/run|command|exec|shell/i, 'Ran', SquareTerminal],
  [/write|edit|propose|patch|change|replace/i, 'Edited', PencilLine],
  [/mcp/i, 'Called', Plug],
];

function callTarget(args: unknown): string {
  if (args === null || typeof args !== 'object') return '';
  for (const key of ['path', 'file', 'command', 'query', 'pattern', 'root', 'tool']) {
    const value = (args as Record<string, unknown>)[key];
    if (typeof value === 'string' && value !== '') return value;
  }
  const first = Object.values(args as Record<string, unknown>).find((value) => typeof value === 'string');
  return typeof first === 'string' ? first : '';
}

function ThreadCallRow({ call }: { readonly call: OperationCall }): JSX.Element {
  const match = CALL_VERBS.find(([pattern]) => pattern.test(call.tool));
  const verb = match?.[1] ?? call.tool.replace(/_/g, ' ');
  const Glyph = match?.[2] ?? Wrench;
  const blocked = call.gate !== null && !call.gate.allowed;
  const target = callTarget(call.args);
  return (
    <li
      className="thread-call"
      data-operation-row={call.id}
      data-operation-kind="call"
      data-operation-tool={call.tool}
      data-operation-outcome={call.outcome}
      data-blocked={blocked ? 'yes' : 'no'}
    >
      <details>
        <summary className="thread-call-head" title={gateLabel(call)}>
          <Glyph size={14} strokeWidth={1.75} aria-hidden="true" />
          <span className="thread-call-verb">{blocked ? 'Blocked' : verb}</span>
          <span className="thread-call-target">{target}</span>
          <span className="thread-call-ms">{call.ms < 1000 ? `${call.ms} ms` : `${(call.ms / 1000).toFixed(1)} s`}</span>
        </summary>
        <pre className="thread-call-body">{preview(call.refusal ?? call.observation)}</pre>
      </details>
    </li>
  );
}

export function OperationPane({ variant = 'pane' }: { readonly variant?: 'pane' | 'thread' } = {}): JSX.Element | null {
  const inThread = variant === 'thread';
  const paneOpen = useKeplerStore((state) => state.operationOpen);
  /** Inside Home's thread the conversation is always live; as a pane it follows the toggle. */
  const open = inThread || paneOpen;
  const setOpen = useKeplerStore((state) => state.setOperationOpen);
  const root = useKeplerStore(openRoot);

  const [catalogue, setCatalogueState] = useState<OperationCatalogueView | null>(null);
  /** The latest catalogue, read by `start` so a question re-asked right after a model is picked sees it. */
  const catalogueRef = useRef<OperationCatalogueView | null>(null);
  const setCatalogue = useCallback((view: OperationCatalogueView | null): void => {
    catalogueRef.current = view;
    setCatalogueState(view);
  }, []);
  /**
   * True when a question was asked with no model connected. The build's fixed script is never shown as
   * an answer to a person's sentence; they get one card that connects a model instead.
   */
  const [needsModel, setNeedsModel] = useState(false);
  const [catalogueTick, setCatalogueTick] = useState(0);
  const [absence, setAbsence] = useState<string | null>(null);
  const [entries, setEntries] = useState<readonly TranscriptEntry[]>([]);
  const [runId, setRunId] = useState<string | null>(null);
  const [state, setState] = useState<OperationRunState | null>(null);
  const [draft, setDraft] = useState('');
  const [note, setNote] = useState<string | null>(null);
  /** The prompt a person sent, echoed in the thread as their turn. */
  const [asked, setAsked] = useState<string | null>(null);
  /**
   * K31 (M4): the conversation so far. Each finished run becomes a turn (its question and its answer)
   * and the next run is sent them as history, so a follow-up reads the earlier answer. Rewind drops a
   * turn and every turn after it from what the agent is sent.
   */
  const [turns, setTurns] = useState<readonly { readonly prompt: string; readonly answer: string; readonly plan: boolean }[]>([]);
  const askedRef = useRef<{ prompt: string; plan: boolean } | null>(null);
  const proseRef = useRef<string[]>([]);
  /** Stops pressed before the invoke has answered with the investigation id. */
  const pendingStops = useRef<Set<number>>(new Set());
  /** K31 (M5): what a question asked while one is answered does (queue or interrupt), and the waiting one. */
  const whileWorking = useSettingValue('agent.queue');
  const compact = useSettingValue('agent.compact') !== 'false';
  const useRules = useSettingValue('agent.rules') !== 'false';
  /** K31 (M5): ask before a job or a download, unless Settings › Agent says automatic. */
  const approvals = useSettingValue('agent.approvals') === 'automatic' ? ('auto' as const) : ('ask' as const);
  const [asks, setAsks] = useState<readonly OperationAskView[]>([]);
  useEffect(() => {
    const channel = bridge();
    if (channel?.onOperationAsk === undefined) return undefined;
    return channel.onOperationAsk((ask) => {
      if (runRef.current !== null && ask.runId !== null && ask.runId !== runRef.current) return;
      setAsks((current) => [...current, ask]);
    });
  }, []);
  const answer = useCallback((askId: string, allow: boolean): void => {
    setAsks((current) => current.filter((one) => one.askId !== askId));
    void bridge()?.operationAnswer?.({ askId, allow });
  }, []);
  const askCards =
    asks.length === 0 ? null : (
      <div className="operation-asks" data-operation-asks={asks.length}>
        {asks.map((ask) => (
          <div key={ask.askId} className="operation-ask" role="alertdialog" aria-label={ask.line} data-operation-ask={ask.tool}>
            <span className="operation-ask-line clamp-1" title={ask.detail}>{ask.line}</span>
            <span className="operation-ask-actions">
              <button type="button" className="operation-ask-deny" data-operation-ask-answer="deny" onClick={() => answer(ask.askId, false)}>Not now</button>
              <button type="button" className="operation-ask-allow" data-operation-ask-answer="allow" onClick={() => answer(ask.askId, true)}>Run it</button>
            </span>
          </div>
        ))}
      </div>
    );
  const pendingAsk = useRef<string | null>(null);
  /** Whether the run shown below is already the last turn, so it is not drawn twice. */
  const [shownIsLast, setShownIsLast] = useState(false);
  /** 'live' while the stream is writing, 'record' once the transcript was read back. */
  const [source, setSource] = useState<'live' | 'record'>('live');
  /** The lanes of a coordinated investigation, in plan order, kept apart from the parent's rows. */
  const [lanes, setLanes] = useState<readonly LaneView[]>([]);
  /** The run a stop is aimed at, read at the instant the entry lands rather than captured by a render. */
  const runRef = useRef<string | null>(null);
  /**
   * Which of the dock's three panes is open. Chat is the run as a conversation, Proposed diffs is
   * the changes it asked to make, and Trace is every call with the gate's verdict on it — the same
   * record read three ways, so no fact is behind a keystroke that is not also in a tab.
   */
  const [panel, setPanel] = useState<'chat' | 'diffs' | 'trace'>('chat');
  /**
   * Prose between the moment it starts arriving and the moment its row lands. It is deliberately not
   * part of `entries`: a transcript that grew a row per token would be unreadable, and the point of
   * this text is only to show that the model is working rather than stuck.
   */
  const [live, setLive] = useState('');
  /**
   * Thinking as it arrives, in its own buffer, because it is not the answer.
   *
   * A thinking model can be silent here for minutes while it works; the block below is what tells a
   * person watching that the run is alive. Its last line is what is shown, since a monologue that
   * scrolls is harder to read than the sentence being written.
   */
  const [thought, setThought] = useState('');
  /** Seconds since the run started, so "working" and "stuck" do not look the same. */
  const [elapsed, setElapsed] = useState(0);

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
  }, [open, catalogueTick]);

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
      const parent = runRef.current;
      /**
       * A lane's rows are its own: they are grouped under its place in the plan rather than appended
       * to the parent's transcript, because four interleaved monologues is not a conversation. The
       * prefix is the child run id the coordinator chose, so the grouping needs no extra channel.
       *
       * A child can speak before the invoke that started it has answered the renderer with the parent
       * id, so the first lane row adopts the parent from its own prefix rather than dropping the row.
       */
      const laneParent = parent ?? /^(.+):lane-\d+$/.exec(entry.runId)?.[1] ?? null;
      if (laneParent !== null && entry.runId.startsWith(`${laneParent}:lane-`)) {
        if (parent === null) {
          runRef.current = laneParent;
          setRunId(laneParent);
        }
        const index = Number(entry.runId.slice(laneParent.length + ':lane-'.length));
        setLanes((current) =>
          current.map((lane) => {
            if (lane.index !== index) return lane;
            return {
              ...lane,
              runId: entry.runId,
              calls: lane.calls + (entry.kind === 'operation' ? 1 : 0),
              entries: [...lane.entries, entry],
              state: entry.kind === 'run-end' ? stateOf([entry]) : lane.state === 'waiting' ? 'running' : lane.state,
              answer: entry.kind === 'run-end' ? entry.say : lane.answer,
              verdict: entry.kind === 'run-end' ? provenanceOf(entry) : lane.verdict,
            };
          }),
        );
        return;
      }
      if (parent === null || entry.runId !== parent) return;
      setEntries((current) => [...current, entry]);
      if (entry.kind === 'prose') proseRef.current = [...proseRef.current, entry.say];
      if (entry.kind === 'run-end' && askedRef.current !== null) {
        const finished = askedRef.current;
        const merged = laneResultsOf(entry);
        /** A coordinated answer is its lanes; the parent's end row is the one that names them. */
        const answer = merged.length > 0 ? entry.say : proseRef.current.join('\n').trim();
        askedRef.current = null;
        if (merged.length > 0) {
          setLanes((current) =>
            merged.map((one) => {
              const live = current.find((lane) => lane.index === one.index);
              return { ...one, entries: live?.entries ?? [], verdict: live?.verdict ?? null };
            }),
          );
        }
        if (answer !== '') {
          setTurns((current) => [...current, { prompt: finished.prompt, answer, plan: finished.plan }]);
          setShownIsLast(true);
        }
      }
      /** The row is the record; the stream was only the pretence of one, and it stops here. */
      if (entry.kind === 'prose') setLive('');
      /** The row replaces the stream, the same way prose does. */
      if (entry.kind === 'thinking') setThought('');
      if (entry.kind === 'run-end') {
        useAgentActivity.getState().set({ running: false, startedAt: null, unread: useKeplerStore.getState().station !== 'loop' });
        if (pendingAsk.current !== null) {
          const next = pendingAsk.current;
          pendingAsk.current = null;
          window.setTimeout(() => window.dispatchEvent(new CustomEvent(AGENT_ASK, { detail: { prompt: next } })), 0);
        }
        setState(stateOf([entry]));
        setLive('');
        setThought('');
      }
    });
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const channel = bridge();
    if (channel?.onOperationDelta === undefined) return undefined;
    return channel.onOperationDelta((delta) => {
      if (runRef.current === null || delta.runId !== runRef.current) return;
      setLive((current) => current + delta.text);
    });
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const channel = bridge();
    if (channel?.onOperationThinking === undefined) return undefined;
    return channel.onOperationThinking((delta) => {
      if (runRef.current === null || delta.runId !== runRef.current) return;
      setThought((current) => current + delta.text);
    });
  }, [open]);

  /** A clock that only runs while a run does, so nothing keeps ticking after the answer lands. */
  useEffect(() => {
    if (state !== 'running') return undefined;
    const started = Date.now();
    setElapsed(0);
    const timer = setInterval(() => setElapsed(Math.round((Date.now() - started) / 1000)), 1_000);
    return () => clearInterval(timer);
  }, [state, runId]);

  const start = useCallback((given?: string): void => {
    const channel = bridge();
    const prompt = given ?? draft;
    if (channel?.operationRun === undefined) {
      if (given !== undefined) {
        setAsked(prompt.trim());
        setState('failed');
        setNote('the agent is not attached to this window, so nothing was asked');
      }
      return;
    }
    if (prompt.trim() === '') return;
    if (promptTooLong(prompt.trim())) {
      setNote(PROMPT_TOO_LONG);
      return;
    }
    const showSetup = (): void => {
      setAsked(prompt.trim());
      setEntries([]);
      setLanes([]);
      setState(null);
      setNote(null);
      setNeedsModel(true);
      useAgentActivity.getState().set({ prompt: null, running: false, startedAt: null, unread: false });
    };
    const run = channel.operationRun;
    const launch = (): void => {
      setNeedsModel(false);
      useAgentActivity.getState().set({ prompt: prompt.trim(), running: true, startedAt: Date.now(), unread: false });
      /** `/plan …` or `plan: …` asks for numbered steps with the acting tools withheld. */
      const planned = /^(?:\/plan\b|plan:)\s*/i.exec(prompt.trim());
      const question = planned === null ? prompt.trim() : prompt.trim().slice(planned[0].length);
      askedRef.current = { prompt: question, plan: planned !== null };
      proseRef.current = [];
      setShownIsLast(false);
      setEntries([]);
      setLanes([]);
      setAsked(prompt.trim() === '' ? null : prompt.trim());
      setState('running');
      setSource('live');
      setNote(null);
      setRunId(null);
      runRef.current = null;
      setLive('');
      setThought('');
      setElapsed(0);
      void run({ prompt: question, root, history: turns.map(({ prompt: asked, answer }) => ({ prompt: asked, answer })), mode: planned === null ? 'agent' : 'plan', compact, rules: useRules, approvals })
        .then((started) => {
          setRunId(started.id);
          runRef.current = started.id;
        })
        .catch((error: unknown) => {
          setState('failed');
          setNote(refusalSentence(error));
          useAgentActivity.getState().set({ running: false, startedAt: null });
        });
    };
    /** The model check waits for the catalogue when a question arrives before it has been read. */
    const known = catalogueRef.current;
    if (known === null && channel.operationCatalogue !== undefined) {
      void channel
        .operationCatalogue()
        .then((view) => {
          setCatalogue(view);
          if (view.scripted) showSetup();
          else launch();
        })
        .catch(() => launch());
      return;
    }
    if (known?.scripted === true) {
      showSetup();
      return;
    }
    launch();
  }, [draft, root, turns, compact, useRules, approvals, catalogue]);

  /**
   * The same question as four lanes. The parent record carries the plan; each child keeps its own
   * rows, and the pane groups them by the place the coordinator gave them.
   */
  const startInvestigate = useCallback((given?: string): void => {
    const channel = bridge();
    const prompt = (given ?? draft).trim();
    if (prompt === '') return;
    if (channel?.operationInvestigate === undefined) {
      setAsked(prompt);
      setState('failed');
      setNote('the coordinator is not attached to this window, so no lane was started');
      return;
    }
    askedRef.current = { prompt, plan: false };
    proseRef.current = [];
    pendingStops.current.clear();
    setShownIsLast(false);
    setEntries([]);
    setAsked(prompt);
    setState('running');
    setSource('live');
    setNote(null);
    setRunId(null);
    runRef.current = null;
    setLive('');
    setThought('');
    setElapsed(0);
    setLanes(
      OPERATION_ROLE_IDS.map((role, index) => ({
        index,
        role,
        state: 'waiting' as const,
        runId: '',
        calls: 0,
        answer: '',
        entries: [],
        verdict: null,
      })),
    );
    void channel
      .operationInvestigate({
        prompt,
        root,
        roles: OPERATION_ROLE_IDS,
        parallel: true,
        history: turns.map(({ prompt: asked, answer }) => ({ prompt: asked, answer })),
        approvals,
      })
      .then((started) => {
        setRunId(started.id);
        runRef.current = started.id;
        setLanes((current) => current.map((lane) => (lane.runId === '' ? { ...lane, runId: `${started.id}:lane-${String(lane.index)}` } : lane)));
        /** A Stop pressed while the plan was starting is sent now, not forgotten. */
        const stops = [...pendingStops.current];
        pendingStops.current.clear();
        for (const index of stops) void channel.operationCancelLane?.({ id: started.id, index });
      })
      .catch((error: unknown) => {
        const sentence = refusalSentence(error);
        setState('failed');
        setNote(sentence);
        /** A failed start has no parent end row to settle the plan, so every waiting lane is named failed here. */
        setLanes((current) => current.map((lane) => (lane.state === 'waiting' ? { ...lane, state: 'failed' as const, answer: sentence } : lane)));
      });
  }, [draft, root, turns, approvals]);

  const stopLane = useCallback(
    (index: number): void => {
      const channel = bridge();
      if (channel?.operationCancelLane === undefined) return;
      if (runId === null) {
        /** The invoke has not named the investigation yet; the press is held until it does. */
        pendingStops.current.add(index);
        setNote('the lane will stop as soon as the investigation has an id');
        return;
      }
      void channel.operationCancelLane({ id: runId, index }).then((answer) => {
        if (!answer.stopped && answer.sentence !== null) setNote(answer.sentence);
      });
    },
    [runId],
  );

  const stop = useCallback((): void => {
    const channel = bridge();
    if (channel?.operationCancel === undefined || runId === null) return;
    void channel.operationCancel(runId).then((answer) => {
      if (!answer.stopped && answer.sentence !== null) setNote(answer.sentence);
    });
  }, [runId]);

  /** Home's one composer asks through an event; only the conversation in the thread listens. */
  useEffect(() => {
    if (!inThread) return undefined;
    const onAsk = (event: Event): void => {
      const prompt = (event as CustomEvent<{ prompt?: string }>).detail?.prompt;
      if (typeof prompt !== 'string' || prompt.trim() === '') return;
      if (runRef.current !== null && askedRef.current !== null) {
        /** One is being answered: it waits, or the answer in progress is stopped and it starts after. */
        pendingAsk.current = prompt;
        if (whileWorking === 'interrupt') stop();
        return;
      }
      start(prompt);
    };
    /** An investigation is not queued behind an answer: the lanes are a different question. */
    const onInvestigate = (event: Event): void => {
      const prompt = (event as CustomEvent<{ prompt?: string }>).detail?.prompt;
      if (typeof prompt !== 'string' || prompt.trim() === '') return;
      if (askedRef.current !== null) {
        setNote('an answer is in progress, so the lanes wait for it to finish before they can start');
        return;
      }
      startInvestigate(prompt);
    };
    window.addEventListener(AGENT_ASK, onAsk);
    window.addEventListener(AGENT_INVESTIGATE, onInvestigate);
    return () => {
      window.removeEventListener(AGENT_ASK, onAsk);
      window.removeEventListener(AGENT_INVESTIGATE, onInvestigate);
    };
  }, [inThread, start, startInvestigate, stop, whileWorking]);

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
      setAsked(null);
      setState(run.state);
      setSource('record');
    });
  }, [runId]);

  const running = state === 'running';
  /** The thread tells the composer it is answering, and stops when the composer's square is pressed. */
  useEffect(() => {
    if (!inThread) return undefined;
    useLoopRun.getState().setAsking(running);
    if (!running) return undefined;
    window.addEventListener(AGENT_STOP, stop);
    return () => {
      window.removeEventListener(AGENT_STOP, stop);
      useLoopRun.getState().setAsking(false);
    };
  }, [inThread, running, stop]);
  if (!open) return null;

  if (inThread) {
    // Home's thread: the person's question, the agent's work and answer, and the run's diffs and
    // trace folded underneath. No head, no tabs, no box of its own: the composer is Home's.
    return (
      <section className="operation operation-in-thread" aria-label="Agent" data-operation="thread" data-operation-state={state ?? 'idle'} data-operation-source={source}>
        {turns.length === 0 ? null : (
          <ol className="operation-turns" data-operation-turns={turns.length} aria-label="Earlier in this conversation">
            {(shownIsLast ? turns.slice(0, -1) : turns).map((turn, index) => (
              <li key={`${index}-${turn.prompt.slice(0, 20)}`} className="operation-turn">
                <p className="loop-you">{turn.plan ? `Plan: ${turn.prompt}` : turn.prompt}</p>
                <p className="operation-turn-answer" title={turn.answer}>
                  {turn.answer.split('\n').find((line) => line.trim() !== '') ?? ''}
                </p>
                <button
                  type="button"
                  className="operation-rewind"
                  data-operation-rewind={index}
                  title="Rewind to before this question: it and everything after it are no longer sent to the agent"
                  onClick={() => {
                    setTurns(turns.slice(0, index));
                    setShownIsLast(false);
                  }}
                >
                  Rewind to here
                </button>
              </li>
            ))}
          </ol>
        )}
        {asked === null ? null : <p className="loop-you" data-operation-user="true">{asked}</p>}
        {needsModel ? (
          <article className="loop-reply" aria-label="The agent's reply" data-operation-needs-model>
            <ModelSetupCard
              onPick={() => useAgentActivity.getState().set({ prompt: asked, running: true, startedAt: Date.now(), unread: false })}
              onFail={() => useAgentActivity.getState().set({ prompt: null, running: false, startedAt: null })}
              onReady={() => {
                setNeedsModel(false);
                setCatalogueTick((tick) => tick + 1);
                const again = asked;
                // The catalogue is read again before the question is re-asked, so it reaches the model.
                const channel = bridge();
                void channel?.operationCatalogue?.().then((view) => {
                  setCatalogue(view);
                  if (again !== null && !view.scripted) window.setTimeout(() => window.dispatchEvent(new CustomEvent(AGENT_ASK, { detail: { prompt: again } })), 0);
                });
              }}
            />
          </article>
        ) : null}
        {needsModel || lanes.length === 0 ? null : (
          <section className="operation-lanes" data-operation-lanes={lanes.length} aria-label="The investigation's lanes">
            <p className="operation-lanes-title">
              Four lanes
              <span>{lanes.filter((lane) => lane.state === 'answered').length} of {lanes.length} answered</span>
            </p>
            <ol className="operation-lane-list">
              {lanes.map((lane) => {
                const calls = lane.entries.map(callOf).filter((call): call is OperationCall => call !== null);
                return (
                  <li
                    key={lane.index}
                    className="operation-lane"
                    data-operation-lane={lane.index}
                    data-lane-role={lane.role}
                    data-lane-state={lane.state}
                  >
                    <div className="operation-lane-head">
                      <span className="operation-lane-name">{OPERATION_ROLE_TITLES[lane.role]}</span>
                      <span className="operation-lane-state">{lane.state}</span>
                      {calls.length === 0 ? null : (
                        <span className="operation-lane-count">{calls.length} call{calls.length === 1 ? '' : 's'}</span>
                      )}
                      {lane.state === 'running' || lane.state === 'waiting' ? (
                        <button type="button" className="operation-lane-stop" data-lane-cancel onClick={() => stopLane(lane.index)}>
                          Stop lane
                        </button>
                      ) : null}
                    </div>
                    {calls.length === 0 ? null : (
                      <details className="operation-lane-calls">
                        <summary>{calls.length} call{calls.length === 1 ? '' : 's'}</summary>
                        <ul className="operation-calls">
                          {calls.map((call) => (
                            <CallRow key={call.id} call={call} toolClass={null} />
                          ))}
                        </ul>
                      </details>
                    )}
                    {lane.answer.trim() === '' ? null : <p className="operation-lane-answer">{lane.answer}</p>}
                    {lane.verdict === null || lane.verdict.ok ? null : <p className="operation-lane-verdict">{lane.verdict.sentence}</p>}
                  </li>
                );
              })}
            </ol>
          </section>
        )}
        {needsModel ? null : (
        <article className="loop-reply" aria-label="The agent's reply">
          <p className="loop-reply-from">Agent</p>
          {running ? (
            <p className="operation-working" role="status" data-operation-working="true" data-operation-elapsed={elapsed}>
              {entries.length === 0 ? `Thinking · ${elapsed}s` : `Working · ${entries.length} step${entries.length === 1 ? '' : 's'} · ${elapsed}s`}
            </p>
          ) : null}
          {absence === null ? null : <p className="operation-absence" role="status">{absence}</p>}
          {note === null || absence !== null ? null : <p className="operation-note" role="status">{note}</p>}
          {thought.trim() === '' ? null : (
            <details className="operation-thought" data-operation-thinking="true">
              <summary className="operation-thought-label">Thinking</summary>
              <p className="operation-thought-text">{thought.length > 1_200 ? `…${thought.slice(-1_200)}` : thought}</p>
            </details>
          )}
          {askCards}
          {live.trim() === '' ? null : (
            <p className="operation-live" data-operation-live="true" aria-live="polite">
              {live}
            </p>
          )}
          <ol className="operation-transcript" data-operation-rows={entries.length}>
            {entries.map((entry) => {
              const call = callOf(entry);
              if (call !== null) {
                return <ThreadCallRow key={entry.seq} call={call} />;
              }
              if (entry.kind === 'thinking') return null;
              // The end row repeats the last thing said; it is drawn once.
              if (entry.kind === 'run-end' && entries.some((one) => one.kind === 'prose' && one.say.trim() === entry.say.trim())) return null;
              const said = entry.kind === 'prose' || entry.kind === 'run-start';
              return (
                <li key={entry.seq} className={said ? 'operation-said' : 'operation-status'} data-operation-row={entry.seq} data-operation-kind={entry.kind}>
                  {entry.say}
                </li>
              );
            })}
          </ol>
          {proposedOf(entries).length === 0 ? null : (
            <details className="loop-more" data-operation-diffs={proposedOf(entries).length}>
              <summary>{`${proposedOf(entries).length} proposed change${proposedOf(entries).length === 1 ? '' : 's'}`}</summary>
              <ol className="operation-diff-list">
                {proposedOf(entries).map((change) => (
                  <li key={change.id} className="operation-diff" data-operation-diff={change.id}>
                    <p className="operation-diff-head">{change.file}</p>
                    {change.patch === null ? null : <pre className="operation-diff-text">{change.patch}</pre>}
                  </li>
                ))}
              </ol>
            </details>
          )}
          {/* K31 (M4): a finished plan is an artifact: comment on its steps, then Proceed or Revise. */}
          {!running && shownIsLast && turns[turns.length - 1]?.plan === true ? (
            <PlanArtifact key={turns.length} answer={turns[turns.length - 1]!.answer} onSend={(text) => start(text)} />
          ) : null}
          {running ? null : <ReplyMeta text={entries.filter((entry) => entry.kind === 'prose').map((entry) => entry.say).join('\n')} />}
        </article>
        )}
      </section>
    );
  }


  return (
    <div className="operation-scrim">
      <section className="operation" aria-label="Agent operations" data-operation="pane" data-operation-state={state ?? 'idle'} data-operation-source={source}>
        <header className="operation-head">
          <h2 className="operation-title">Agent</h2>
          <span
            className="operation-fact"
            data-operation-provider={catalogue?.provider ?? 'none'}
            data-operation-scripted={catalogue?.scripted === true ? 'true' : 'false'}
            title={
              catalogue === null
                ? undefined
                : `${catalogue.tools.length} tools · ${catalogue.provider ?? 'no model'} · ceiling ${catalogue.ceiling}`
            }
          >
            {catalogue === null ? '' : catalogue.scripted ? 'No model' : (catalogue.provider ?? 'No model')}
          </span>
          <div className="operation-head-actions">
            <button
              type="button"
              className="operation-icon"
              onClick={readRecord}
              disabled={runId === null || running}
              data-operation-action="record"
              aria-label="Open the run record"
              title="Open the run record"
            >
              <FileText size={14} strokeWidth={1.75} aria-hidden="true" />
            </button>
            <button type="button" className="operation-icon" onClick={() => setOpen(false)} aria-label="Close" title="Close ⌘J">
              <X size={15} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        </header>

        <div className="operation-tabs" role="tablist" aria-label="Agent panes">
          {([
            ['chat', 'Chat'],
            ['diffs', 'Proposed diffs'],
            ['trace', 'Trace'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              className="operation-tab"
              aria-selected={panel === id}
              data-operation-tab={id}
              onClick={() => setPanel(id)}
            >
              {label}
              {id === 'diffs' && proposedOf(entries).length > 0 ? ` ${proposedOf(entries).length}` : ''}
            </button>
          ))}
        </div>

        {/*
          What is answering, in the product's own words: a model with its source, or a script with
          exactly what to add and where. A scripted run is never left to be read as a model's.
        */}
        {catalogue?.scripted === true ? (
          <div className="operation-keyless" role="status" data-operation-model="scripted" data-operation-model-sentence={catalogue.sentence}>
            {/* Beta pre-launch: lead with what answers today; Kepler-hosted cloud models stay coming soon. */}
            <p className="operation-keyless-title">Add a model to use the agent</p>
            <p className="operation-keyless-text" data-operation-coming-soon title={`${CLOUD_MODELS_COMING_SOON}; your own key works once Privacy › Allow cloud calls is on`}>
              Ollama or LM Studio on this Mac, or your own key (Privacy › Allow cloud calls). Kepler ships no cloud key; hosted models are coming soon.
            </p>
          </div>
        ) : catalogue === null ? null : (
          <span className="vh" data-operation-model="model" data-operation-model-sentence={catalogue.sentence}>
            {catalogue.sentence}
          </span>
        )}

        <ModelRow open={catalogue?.scripted === true} />

        {absence === null ? null : <p className="operation-absence" role="status">{absence}</p>}

        {note === null ? null : <p className="operation-note" role="status">{note}</p>}

        {panel === 'chat' ? (
        <>
        <div className="operation-thread" data-operation-panel="chat">
          {asked === null ? null : (
            <div className="operation-user" data-operation-user="true">
              <p className="operation-user-text">{asked}</p>
            </div>
          )}
          {running ? (
          <p className="operation-working" role="status" data-operation-working="true" data-operation-elapsed={elapsed}>
            {entries.length === 0
              ? `waiting for the first word from the model · ${elapsed}s`
              : `${entries.length} row${entries.length === 1 ? '' : 's'} recorded · ${elapsed}s · still working`}
          </p>
        ) : null}

        {thought.trim() === '' ? null : (
          <details className="operation-thought" data-operation-thinking="true" open>
            <summary className="operation-thought-label">
              Thinking
            </summary>
            <p className="operation-thought-text">{thought.length > 1_200 ? `…${thought.slice(-1_200)}` : thought}</p>
          </details>
        )}

        {askCards}
        {live.trim() === '' ? null : (
          <p className="operation-live" data-operation-live="true" aria-live="polite">
            {live}
          </p>
        )}

        <ol className="operation-transcript" data-operation-rows={entries.length}>
          {entries.map((entry) => {
            const call = callOf(entry);
            if (call !== null) {
              /** The class is the tool's own declaration, read from the catalogue the pane already holds. */
              const declared = catalogue?.tools.find((one) => one.name === call.tool)?.toolClass ?? null;
              return <CallRow key={entry.seq} call={call} toolClass={declared} />;
            }
            /**
             * Thinking is recorded, and it is folded away by default: a reader of the record wants
             * the answer and the calls, and wants to be able to see what the model thought on the
             * way there. It is a row rather than prose because it is not what the model said.
             */
            if (entry.kind === 'thinking') {
              return (
                <li key={entry.seq} className="operation-status" data-operation-row={entry.seq} data-operation-kind="thinking">
                  <details className="operation-thought" data-operation-thinking-row="true">
                    <summary className="operation-thought-label">
                      Thought
                    </summary>
                    <pre className="operation-thought-text">{entry.say}</pre>
                  </details>
                </li>
              );
            }
            const said = entry.kind === 'prose' || entry.kind === 'run-start';
            const verdict: ProvenanceVerdict | null = provenanceOf(entry);
            return (
              <li
                key={entry.seq}
                className={said ? 'operation-said' : 'operation-status'}
                data-operation-row={entry.seq}
                data-operation-kind={entry.kind}
                {...(verdict === null ? {} : { 'data-operation-provenance': verdict.ok ? 'backed' : 'unbacked' })}
              >
                {entry.say}
                {verdict === null ? null : (
                  <p
                    className={verdict.ok ? 'operation-provenance' : 'operation-provenance operation-provenance-unbacked'}
                    data-operation-provenance-line={verdict.ok ? 'backed' : 'unbacked'}
                    data-operation-unbacked={verdict.unbacked.join(' ')}
                  >
                    {verdict.sentence}
                  </p>
                )}
              </li>
            );
          })}
        </ol>

          {entries.length === 0 ? (
            <p className="operation-empty">Ask about your runs, takes and code.</p>
          ) : null}
        </div>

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
            placeholder={catalogue?.scripted === true ? 'Add a key to chat' : 'Ask the agent…'}
          />
          <button
            type="submit"
            className="operation-primary operation-send"
            aria-label="Run"
            title="Run"
            disabled={running || draft.trim() === '' || promptTooLong(draft.trim()) || catalogue?.scripted === true}
            data-operation-action="run"
          >
            <ArrowUp size={16} strokeWidth={2} aria-hidden="true" />
            <span className="vh">Run</span>
          </button>
          <button type="button" className="operation-stop" onClick={stop} disabled={!running} data-operation-action="stop">
            Stop
          </button>
        </form>
        {promptTooLong(draft.trim()) ? (
          <p className="prompt-too-long" role="alert" data-prompt-too-long>{PROMPT_TOO_LONG}</p>
        ) : null}
        </>
        ) : panel === 'diffs' ? (
          <div className="operation-diffs" role="tabpanel" data-operation-panel="diffs" data-operation-diffs={proposedOf(entries).length}>
            {proposedOf(entries).length === 0 ? (
              <p className="operation-empty">
                No change has been proposed in this run. A proposal appears here as the diff it would write, and
                nothing is written until a person accepts it in Code.
              </p>
            ) : (
              <ol className="operation-diff-list">
                {proposedOf(entries).map((change) => (
                  <li key={change.id} className="operation-diff" data-operation-diff={change.id} data-operation-diff-file={change.file}>
                    <p className="operation-diff-head mono">
                      {`${change.deleting ? 'delete' : change.patch === null ? 'replace' : 'patch'} · ${change.file}`}
                    </p>
                    {change.patch === null ? (
                      <p className="operation-diff-note">
                        {change.deleting
                          ? 'the whole file would be removed'
                          : 'the whole file would be replaced; the diff is computed when it is reviewed in Code'}
                      </p>
                    ) : (
                      <pre className="operation-diff-text">{change.patch}</pre>
                    )}
                    <p className="operation-diff-gate mono">{gateLabel(change.call)}</p>
                  </li>
                ))}
              </ol>
            )}
          </div>
        ) : (
          <div className="operation-trace" role="tabpanel" data-operation-panel="trace" data-operation-calls={callsOf(entries).length}>
            {callsOf(entries).length === 0 ? (
              <p className="operation-empty">No call has been made in this run.</p>
            ) : (
              <ol className="operation-transcript">
                {callsOf(entries).map((call) => (
                  <CallRow key={call.id} call={call} toolClass={catalogue?.tools.find((one) => one.name === call.tool)?.toolClass ?? null} />
                ))}
              </ol>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

/** Under a finished answer, as Antigravity's thread: one quiet copy button on the right. */
function ReplyMeta({ text }: { readonly text: string }): JSX.Element | null {
  const [copied, setCopied] = useState(false);
  if (text.trim() === '') return null;
  return (
    <div className="operation-reply-meta" data-operation-reply-meta>
      <button
        type="button"
        aria-label={copied ? 'Copied' : 'Copy the answer'}
        title={copied ? 'Copied' : 'Copy'}
        data-operation-copy
        onClick={() => {
          void navigator.clipboard?.writeText(text).then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          });
        }}
      >
        {copied ? <Check size={14} strokeWidth={1.75} aria-hidden="true" /> : <Copy size={14} strokeWidth={1.75} aria-hidden="true" />}
      </button>
    </div>
  );
}
