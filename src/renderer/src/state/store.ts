import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { isStationId, isTempo, type StationId, type Tempo } from '@renderer/design/shell';
import { createEpisodeSlice, type EpisodeSlice } from '@renderer/state/episodes';
import { createFossilSlice, type FossilSlice } from '@renderer/state/fossils';
import type { AuditReport } from '../../../shared/audit';
import type { AuditSource } from '@renderer/stations/audit/source';
import type { Disposition, RepairOutcome } from '@renderer/stations/code/proposal';
import type {
  AnyVerdictReason,
  Verdict,
  VerdictTarget,
  VerdictValue,
} from '../../../shared/verdict';
import { currentFor } from '@renderer/stations/audit/reasons';
import {
  buildIterations,
  claimRef,
  joinedIterations,
  stepIteration,
  type ClaimRef,
  type Iteration,
  type RunRef,
} from '../../../shared/iteration';

/**
 * One store, one selection, one playhead (spec 4.1). The episode slice lives in
 * its own file because the table owns it; the shell owns the frame around it.
 */
export interface KeplerState extends EpisodeSlice, FossilSlice {
  station: StationId;
  /**
   * The station the canvas last showed, which the Record layer draws over.
   *
   * The Record is a layer rather than a seventh plane: a rig is recorded *against* whatever the
   * window is showing, so covering that station with a blank canvas would erase the thing being
   * recorded. Keeping the last station here is what lets the layer be a layer.
   */
  stationBehind: StationId;
  tempo: Tempo;
  /**
   * The iteration every station is a view of, by id. Null until a person picks one, and
   * changing it changes all six surfaces at once — that is the whole point of the object.
   */
  iterationId: string | null;
  /**
   * Whether the glue pane is open under the Code station: a shell in the project folder, and
   * the session it is writing into. Closed every launch, like the other drawers.
   */
  terminalOpen: boolean;
  /**
   * Whether Replay is in its second mode: the judgement the record holds for the episode the
   * verdict was just recorded against, under the pair the bars draw. `W` opens it, because Debug is
   * Replay's mode rather than a seventh station, and it starts closed like every other read.
   */
  replayDebug: boolean;
  /** Whether the corpus drawer is over the stations. A read, so it starts closed every launch. */
  corpusOpen: boolean;
  /** Whether the review queue is over the stations. A read, and it starts closed every launch. */
  reviewOpen: boolean;
  /** Whether the data diff is over the stations. A read of two pins, closed every launch. */
  dataDiffOpen: boolean;
  /** Whether the sweep is over the stations: a definition a person edits, and the runs it asked for. */
  sweepOpen: boolean;
  /** Whether the registry is over the stations: the policies this profile admitted, and the way in. */
  registryOpen: boolean;
  /** Whether the release ladder is over the stations: a versioned task suite and the tag gate. */
  ladderOpen: boolean;
  /** Whether the intake ladder is over the stations: a foreign corpus, and the take table it becomes. */
  intakeOpen: boolean;
  /**
   * The agent pane, which is open by default because it is where the product's core lives now: a
   * machine with no key must see the sentence that says what to add, not discover it behind a key.
   */
  agentOpen: boolean;
  /**
   * Whether the operation pane is over the stations: what the agent asked a typed operation for, what
   * the gate said, what came back. A read of a record, so it starts closed every launch like the rest.
   */
  operationOpen: boolean;
  /**
   * Whether the consent surface is up: the bytes that would leave, and the one decision about them.
   * It is not a setting and it does not persist open — a person is asked when they ask.
   */
  consentOpen: boolean;
  /**
   * What the record proves about the claims and the runs an iteration could be joined to.
   * Held apart from the iteration itself so the join is a pure function of what was read,
   * and so a read that fails leaves the last proven join on screen rather than blanking it.
   */
  claims: readonly ClaimRef[];
  runs: readonly RunRef[];
  /** The audit a station renders, held here so the demo channel sets state rather than props. */
  audit: AuditReport | null;
  /** 'live' when the report came from a scan of this folder, 'recorded' when it did not. */
  auditSource: AuditSource;
  /**
   * A frame something outside the episode station asked it to show, with the episode it belongs to.
   * The station consumes and clears it, so this is a request rather than a second copy of the
   * playhead — the frame a station is actually showing stays that station's own state.
   */
  arrival: { readonly episode: number; readonly frame: number } | null;
  /** The proposal the Code station shows, and what a person did about it. */
  proposal: RepairOutcome | null;
  proposalDisposition: Disposition | null;
  /**
   * The judgements recorded in this session, oldest first. The ledger in the folder
   * is the record; this is the copy the rows are marked from, and it never
   * deletes a row a person's newer judgement replaced.
   */
  verdicts: readonly Verdict[];
  setStation(station: StationId): void;
  setTempo(tempo: Tempo): void;
  setReplayDebug(replayDebug: boolean): void;
  setIteration(iterationId: string | null): void;
  setTerminalOpen(terminalOpen: boolean): void;
  setCorpusOpen(corpusOpen: boolean): void;
  setReviewOpen(reviewOpen: boolean): void;
  setDataDiffOpen(dataDiffOpen: boolean): void;
  setSweepOpen(sweepOpen: boolean): void;
  setRegistryOpen(registryOpen: boolean): void;
  setLadderOpen(ladderOpen: boolean): void;
  setIntakeOpen(intakeOpen: boolean): void;
  setAgentOpen(agentOpen: boolean): void;
  setOperationOpen(operationOpen: boolean): void;
  setConsentOpen(consentOpen: boolean): void;
  /**
   * Moves the global selection one iteration earlier or later, which is what comma and
   * period do at Fit tempo. Reading the index here rather than in the listener keeps the
   * one place that knows how an iteration is derived from where a keystroke happens to land.
   */
  stepSelection(direction: 1 | -1): void;
  /**
   * Reads the folder's claim ledger and the attempts the book holds, and joins what the
   * record proves onto the iterations. Nothing is joined that cannot be tied by a shared
   * reference set and a named checkpoint, so most fields stay null for now — in public.
   */
  attachEvidence(): Promise<void>;
  setAudit(report: AuditReport | null, source?: AuditSource): void;
  arriveAt(episode: number, frame: number): void;
  clearArrival(): void;
  setProposal(outcome: RepairOutcome | null): void;
  setProposalDisposition(disposition: Disposition | null): void;
  /** Records a judgement against the open folder, and keeps E2's row on return. */
  recordVerdict(input: {
    target: VerdictTarget;
    value: VerdictValue;
    /** From the closed list that belongs to the target's kind; the main process refuses a mismatch. */
    reason: AnyVerdictReason;
    actor: string;
  }): Promise<Verdict>;
  /**
   * Reads the folder's judgements back and makes them what the rows are marked
   * from. Resolves through the ledger's own supersession resolution, so the ring
   * describes the record rather than what this window happened to see.
   *
   * A read that fails leaves the marks already on screen alone: clearing them
   * would make a broken read look like a folder nobody judged.
   */
  readVerdicts(): Promise<void>;
}

export const STORAGE_KEY = 'kepler.shell';

/** The folder the record is about: the lab when the brief is loaded, else the dataset. */
export function openRoot(state: KeplerState): string | null {
  if (state.fossils.status === 'ready') {
    return state.fossils.root;
  }
  return state.dataset.status === 'ready' ? state.dataset.index.root : null;
}

/**
 * The iterations every station is a view of, with whatever the record proves joined onto
 * them. One function, so the strip and the inspector cannot disagree about the selection.
 */
export function iterationsOf(state: Pick<KeplerState, 'fossils' | 'claims' | 'runs'>): readonly Iteration[] {
  if (state.fossils.status !== 'ready') {
    return [];
  }
  return joinedIterations(buildIterations(state.fossils.index), { claims: state.claims, runs: state.runs });
}

export const useKeplerStore = create<KeplerState>()(
  persist(
    (set, get) => ({
      ...createEpisodeSlice(set, get),
      ...createFossilSlice(set as (partial: Partial<FossilSlice>) => void),
      /**
       * The loop is where the application opens: a person's first screen is the sentence field and
       * the nine rows it fills, not a station they have to find first. The record's layer sits
       * behind the same station until somebody moves, so `Cmd 2` still covers what was on screen.
       */
      station: 'loop',
      stationBehind: 'loop',
      iterationId: null,
      replayDebug: false,
      terminalOpen: false,
      corpusOpen: false,
      reviewOpen: false,
      dataDiffOpen: false,
      sweepOpen: false,
      registryOpen: false,
      ladderOpen: false,
      intakeOpen: false,
      agentOpen: true,
      operationOpen: false,
      consentOpen: false,
      claims: [],
      runs: [],
      tempo: 'take',
      audit: null,
      auditSource: null,
      arrival: null,
      proposal: null,
      proposalDisposition: null,
      verdicts: [],
      setStation: (station) =>
        set((state) => ({ station, stationBehind: station === 'record' ? state.stationBehind : station })),
      setIteration: (iterationId) => set({ iterationId }),
      setTerminalOpen: (terminalOpen) => set({ terminalOpen }),
      setCorpusOpen: (corpusOpen) => set({ corpusOpen }),
      setReviewOpen: (reviewOpen) => set({ reviewOpen }),
      setDataDiffOpen: (dataDiffOpen) => set({ dataDiffOpen }),
      setSweepOpen: (sweepOpen) => set({ sweepOpen }),
      setRegistryOpen: (registryOpen) => set({ registryOpen }),
      setLadderOpen: (ladderOpen) => set({ ladderOpen }),
      setIntakeOpen: (intakeOpen) => set({ intakeOpen }),
      setAgentOpen: (agentOpen) => set({ agentOpen }),
      setOperationOpen: (operationOpen) => set({ operationOpen }),
      setConsentOpen: (consentOpen) => set({ consentOpen }),
      attachEvidence: async () => {
        const state = get();
        const root = openRoot(state);
        if (root === null || state.fossils.status !== 'ready') {
          return;
        }
        const bridge = typeof window === 'undefined' ? undefined : window.kepler;
        if (bridge === undefined || typeof bridge.claims !== 'function') {
          return;
        }
        // A read that fails leaves what was already proven alone: clearing it would make a
        // broken read look like a folder nothing was ever joined to.
        const claims = await bridge.claims(root).catch(() => null);
        if (claims === null || openRoot(get()) !== root) {
          return;
        }
        set({ claims: claims.map(claimRef) });
        if (typeof bridge.attempts !== 'function' || typeof bridge.takes !== 'function') {
          return;
        }
        // Only the runs whose own command names a digest this folder's iterations carry are
        // read, so the join costs one folder read per run that could actually be evidence.
        const digests = buildIterations(state.fossils.index)
          .map((iteration) => iteration.checkpointId)
          .filter((digest): digest is string => digest !== null);
        const records = await bridge.attempts(50).catch(() => []);
        const runs: RunRef[] = [];
        for (const record of records) {
          const names = record.plan.argv.some((word) => digests.some((digest) => word.includes(digest)));
          if (!names) continue;
          const takes = await bridge.takes(record.id).catch(() => null);
          if (takes === null) continue;
          runs.push({ attemptId: record.id, argv: record.plan.argv, takes: takes.length });
        }
        if (openRoot(get()) !== root) {
          return;
        }
        set({ runs });
      },
      stepSelection: (direction) => {
        const { fossils, iterationId } = get();
        if (fossils.status !== 'ready') {
          return;
        }
        const next = stepIteration(buildIterations(fossils.index), iterationId, direction);
        if (next !== null) {
          set({ iterationId: next });
        }
      },
      setTempo: (tempo) => set({ tempo }),
      setReplayDebug: (replayDebug) => set({ replayDebug }),
      setAudit: (audit, auditSource = null) => set({ audit, auditSource }),
      arriveAt: (episode, frame) => set({ arrival: { episode, frame } }),
      clearArrival: () => set({ arrival: null }),
      setProposal: (proposal) => set({ proposal, proposalDisposition: null }),
      setProposalDisposition: (proposalDisposition) => set({ proposalDisposition }),
      recordVerdict: async (input) => {
        const state = get();
        const root = openRoot(state);
        if (root === null) {
          throw new Error('no folder is open, so there is nothing to record a verdict against');
        }
        const bridge = typeof window === 'undefined' ? undefined : window.kepler;
        if (bridge === undefined || typeof bridge.verdict !== 'function') {
          throw new Error('this build exposes no verdict ledger to record into');
        }
        // A second judgement is a second row naming the first, never an edit.
        const previous = currentFor(state.verdicts, input.target);
        const verdict = await bridge.verdict({
          root,
          target: input.target,
          value: input.value,
          reason: input.reason,
          actor: input.actor,
          supersedes: previous?.id ?? null,
        });
        set({ verdicts: [...get().verdicts, verdict] });
        return verdict;
      },
      readVerdicts: async () => {
        const root = openRoot(get());
        if (root === null) {
          return;
        }
        const bridge = typeof window === 'undefined' ? undefined : window.kepler;
        if (bridge === undefined || typeof bridge.verdicts !== 'function') {
          return;
        }
        const states = await bridge.verdicts({ root });
        // A read that lands after the operator opened another folder describes a
        // folder nobody is looking at, so it is dropped rather than painted.
        if (openRoot(get()) !== root) {
          return;
        }
        set({
          verdicts: states
            .map((state) => state.current)
            .filter((verdict): verdict is Verdict => verdict !== null),
        });
      },
    }),
    {
      name: STORAGE_KEY,
      // A restored value from an older build is checked rather than trusted.
      merge: (persisted, current) => {
        if (typeof persisted !== 'object' || persisted === null) {
          return current;
        }
        const candidate = persisted as Partial<Pick<KeplerState, 'station' | 'tempo'>>;
        const station = isStationId(candidate.station) ? candidate.station : current.station;
        const tempo = isTempo(candidate.tempo) ? candidate.tempo : current.tempo;
        return { ...current, station, tempo };
      },
      // Judgements are not restored: the folder's ledger is the record, and a
      // stale ring restored from a previous session would claim a person decided
      // in a folder this window has not opened.
      partialize: (state) => ({ station: state.station, tempo: state.tempo }),
    },
  ),
);
