import { create } from 'zustand';
import type { ExperimentMode, ExperimentModeCost, ExperimentStep, Trial } from '../../../shared/experiment.ts';

/**
 * The run the window is showing.
 *
 * Out of the station body and into a store because a run is not a view of the station it was
 * started from: a person who presses `Cmd 3` to look at a fit while two hundred demonstrations are
 * generating comes back to the same nine rows, and a surface that dropped them would have taken the
 * run away without saying so. Nothing here is persisted — a run belongs to the session that made
 * it, and the record on disk is the durable copy.
 */
export type LoopPhase = 'idle' | 'checking' | 'refused' | 'running' | 'done' | 'failed';

/** A signature the surface asked this machine for, after the run said nobody was there. */
export interface LoopSignature {
  readonly verify: string | null;
  readonly sentence: string;
}

export interface LoopRunState {
  readonly phase: LoopPhase;
  /** The sentence the run is about, as typed. */
  readonly asked: string | null;
  /** The loop's one line: the refusal, or what the run understood, or the run's own verdict. */
  readonly answer: string | null;
  /** A sentence for a run that could not start at all, unwrapped by `refusalSentence`. */
  readonly detail: string | null;
  /** The rows that have landed, in the order they landed. */
  readonly rows: readonly ExperimentStep[];
  readonly trial: Trial | null;
  readonly signature: LoopSignature | null;
  /** When the newest row landed, on this window's clock, for the elapsed time beside a step. */
  readonly lastRowAt: number;
  /**
   * The world the next run will measure in.
   *
   * It lives with the run rather than in the station body, because a person who walks to another
   * station and comes back has not changed their mind about which world they are asking for.
   */
  readonly mode: ExperimentMode;
  /** What each mode was measured to cost here, once a measurement has landed. */
  readonly costs: Partial<Record<ExperimentMode, ExperimentModeCost>>;

  /**
   * Every task asked in this session, newest first, after the agent list in Cursor's agents window
   * and Devin's sessions: the sidebar reads it, so a run that is working or failed shows from any
   * page. The fields above are the view of the task that is open; a run's rows land on its own
   * record even while another task is being read.
   */
  readonly tasks: readonly LoopTask[];
  /** The task the Home thread shows, or null for an empty Home. */
  readonly activeId: string | null;
  /** The task whose run is in flight, or null. */
  readonly runningId: string | null;
  /** A sentence typed while a run worked, started when it ends (Cursor's and Antigravity's queue). */
  readonly queued: string | null;
  /** What the one composer does with a sentence: run it as a task, or ask the agent about it. */
  readonly intent: 'run' | 'ask';
  /** What Home's thread shows: the open task, or the conversation with the agent. */
  readonly view: 'task' | 'ask';
  /** True while the agent answers an Ask, so the composer shows Antigravity's stop square. */
  readonly asking: boolean;
  setAsking(asking: boolean): void;

  chooseIntent(intent: 'run' | 'ask'): void;
  showView(view: 'task' | 'ask'): void;
  chooseMode(mode: ExperimentMode): void;
  measured(cost: ExperimentModeCost): void;
  begin(sentence: string): void;
  checked(answer: string, rows: readonly ExperimentStep[], refused: boolean): void;
  started(): void;
  row(row: ExperimentStep, at: number): void;
  finished(trial: Trial, answer: string): void;
  failed(detail: string): void;
  signWith(signature: LoopSignature): void;
  /** Home goes back to empty; a run in flight keeps landing on its own record. */
  newTask(): void;
  /** Show a task from the list in the Home thread. */
  open(id: string): void;
  /** Take a finished task out of the list. A running one stays. */
  remove(id: string): void;
  queue(sentence: string | null): void;
}

/** One task in the list: the run as it stood when it last changed. */
export interface LoopTask {
  readonly id: string;
  readonly asked: string;
  readonly phase: LoopPhase;
  readonly answer: string | null;
  readonly detail: string | null;
  readonly rows: readonly ExperimentStep[];
  readonly trial: Trial | null;
  readonly signature: LoopSignature | null;
  readonly lastRowAt: number;
  /** Wall clock, for the relative time on the row. */
  readonly at: number;
  /** Ended while the person was looking at something else (Antigravity's unread dot). */
  readonly unread?: boolean;
}

/** The state before anything has been asked, as one object so a test can put the surface back. */
export const IDLE_LOOP: Pick<
  LoopRunState,
  'phase' | 'asked' | 'answer' | 'detail' | 'rows' | 'trial' | 'signature' | 'lastRowAt' | 'mode' | 'costs' | 'tasks' | 'activeId' | 'runningId' | 'queued' | 'intent' | 'view' | 'asking'
> = {
  phase: 'idle',
  asked: null,
  answer: null,
  detail: null,
  rows: [],
  trial: null,
  signature: null,
  lastRowAt: 0,
  // Kinematic is what the loop does by default, so it is what the control starts on.
  mode: 'kinematic',
  costs: {},
  tasks: [],
  activeId: null,
  runningId: null,
  queued: null,
  intent: 'run',
  view: 'task',
  asking: false,
};

type View = Pick<LoopRunState, 'phase' | 'asked' | 'answer' | 'detail' | 'rows' | 'trial' | 'signature' | 'lastRowAt'>;

const EMPTY_VIEW: View = { phase: 'idle', asked: null, answer: null, detail: null, rows: [], trial: null, signature: null, lastRowAt: 0 };

let serial = 0;

/**
 * A change to the run in flight: written to its record, and to the view when that task is open.
 *
 * With no task at all (a surface put straight into a state by a test) the view is the only copy.
 */
function onRun(state: LoopRunState, patch: Partial<Omit<View, 'asked'>>, ends = false): Partial<LoopRunState> {
  const id = state.runningId ?? state.activeId;
  const visible = id === null || id === state.activeId;
  const unread = ends && !visible ? { unread: true } : {};
  const tasks = id === null ? state.tasks : state.tasks.map((task) => (task.id === id ? { ...task, ...patch, ...unread } : task));
  return { ...(visible ? patch : {}), tasks, ...(ends ? { runningId: null } : {}) };
}

function viewOf(task: LoopTask): View {
  return {
    phase: task.phase,
    asked: task.asked,
    answer: task.answer,
    detail: task.detail,
    rows: task.rows,
    trial: task.trial,
    signature: task.signature,
    lastRowAt: task.lastRowAt,
  };
}

/**
 * The task list outlives the window, as Cursor's agents and Devin's sessions do: finished tasks are
 * written to this window's storage and read back at launch. A task that was still working when the
 * window closed comes back failed, because nothing is running it any more.
 */
const STORED = 'kepler.tasks.v1';
const KEEP = 30;

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

function restored(): readonly LoopTask[] {
  const raw = storage()?.getItem(STORED);
  if (raw === null || raw === undefined) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return (parsed as LoopTask[])
      .filter((task) => typeof task?.id === 'string' && typeof task.asked === 'string')
      .map((task) =>
        task.phase === 'checking' || task.phase === 'running'
          ? { ...task, phase: 'failed' as const, detail: 'Kepler closed while this task was running' }
          : task,
      );
  } catch {
    return [];
  }
}

export const useLoopRun = create<LoopRunState>()((set) => ({
  ...IDLE_LOOP,
  tasks: restored(),

  chooseIntent: (intent) => set({ intent }),
  showView: (view) => set({ view }),
  setAsking: (asking) => set({ asking }),
  chooseMode: (mode) => set({ mode }),
  measured: (cost) => set((state) => ({ costs: { ...state.costs, [cost.mode]: cost } })),
  begin: (sentence) =>
    set((state) => {
      serial += 1;
      const id = `task-${Date.now().toString(36)}-${serial}`;
      const view: View = { ...EMPTY_VIEW, phase: 'checking', asked: sentence };
      const task: LoopTask = { id, at: Date.now(), ...view, asked: sentence };
      return { ...view, tasks: [task, ...state.tasks], activeId: id, runningId: id, view: 'task' as const };
    }),
  checked: (answer, rows, refused) =>
    set((state) => onRun(state, { answer, rows, phase: refused ? 'refused' : 'checking', lastRowAt: performance.now() }, refused)),
  started: () => set((state) => onRun(state, { phase: 'running', lastRowAt: performance.now() })),
  row: (row, at) =>
    set((state) => {
      const id = state.runningId ?? state.activeId;
      const current = id === null ? state.rows : (state.tasks.find((task) => task.id === id)?.rows ?? state.rows);
      // The newest word about a step is the one that stands: the environment build reports itself
      // while it runs, and the row it lands on is the same one its outcome will land on.
      const seen = current.findIndex((existing) => existing.step === row.step);
      const rows = seen < 0 ? [...current, row] : current.map((existing, index) => (index === seen ? row : existing));
      return onRun(state, { rows, lastRowAt: at });
    }),
  finished: (trial, answer) => set((state) => onRun(state, { phase: 'done', trial, rows: trial.steps, answer }, true)),
  failed: (detail) => set((state) => onRun(state, { phase: 'failed', detail }, true)),
  signWith: (signature) =>
    set((state) => ({
      signature,
      tasks: state.tasks.map((task) => (task.id === state.activeId ? { ...task, signature } : task)),
    })),
  newTask: () => set({ ...EMPTY_VIEW, activeId: null, view: 'task' }),
  open: (id) =>
    set((state) => {
      const task = state.tasks.find((candidate) => candidate.id === id);
      return task === undefined
        ? {}
        : { ...viewOf(task), activeId: id, view: 'task' as const, tasks: state.tasks.map((one) => (one.id === id && one.unread === true ? { ...one, unread: false } : one)) };
    }),
  remove: (id) =>
    set((state) => {
      if (id === state.runningId) return {};
      const tasks = state.tasks.filter((task) => task.id !== id);
      return id === state.activeId ? { ...EMPTY_VIEW, tasks, activeId: null } : { tasks };
    }),
  queue: (sentence) => set({ queued: sentence === null || sentence.trim() === '' ? null : sentence.trim() }),
}));

useLoopRun.subscribe((state, previous) => {
  if (state.tasks === previous.tasks) return;
  try {
    storage()?.setItem(STORED, JSON.stringify(state.tasks.slice(0, KEEP)));
  } catch {
    // A full or refused store keeps the list for this session only.
  }
});
