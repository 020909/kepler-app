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

  chooseMode(mode: ExperimentMode): void;
  measured(cost: ExperimentModeCost): void;
  begin(sentence: string): void;
  checked(answer: string, rows: readonly ExperimentStep[], refused: boolean): void;
  started(): void;
  row(row: ExperimentStep, at: number): void;
  finished(trial: Trial, answer: string): void;
  failed(detail: string): void;
  signWith(signature: LoopSignature): void;
}

/** The state before anything has been asked, as one object so a test can put the surface back. */
export const IDLE_LOOP: Pick<LoopRunState, 'phase' | 'asked' | 'answer' | 'detail' | 'rows' | 'trial' | 'signature' | 'lastRowAt' | 'mode' | 'costs'> = {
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
};

export const useLoopRun = create<LoopRunState>()((set) => ({
  ...IDLE_LOOP,

  chooseMode: (mode) => set({ mode }),
  measured: (cost) => set((state) => ({ costs: { ...state.costs, [cost.mode]: cost } })),
  begin: (sentence) => set((state) => ({ ...IDLE_LOOP, mode: state.mode, costs: state.costs, phase: 'checking', asked: sentence })),
  checked: (answer, rows, refused) => set({ answer, rows, phase: refused ? 'refused' : 'checking', lastRowAt: performance.now() }),
  started: () => set({ phase: 'running', lastRowAt: performance.now() }),
  row: (row, at) =>
    set((state) => {
      // The newest word about a step is the one that stands: the environment build reports itself
      // while it runs, and the row it lands on is the same one its outcome will land on.
      const seen = state.rows.findIndex((existing) => existing.step === row.step);
      if (seen < 0) return { rows: [...state.rows, row], lastRowAt: at };
      const rows = [...state.rows];
      rows[seen] = row;
      return { rows, lastRowAt: at };
    }),
  finished: (trial, answer) => set({ phase: 'done', trial, rows: trial.steps, answer }),
  failed: (detail) => set({ phase: 'failed', detail }),
  signWith: (signature) => set({ signature }),
}));
