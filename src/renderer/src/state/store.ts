import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { isStationId, isTempo, type StationId, type Tempo } from '@renderer/design/shell';
import { createEpisodeSlice, type EpisodeSlice } from '@renderer/state/episodes';
import { createFossilSlice, type FossilSlice } from '@renderer/state/fossils';
import type { AuditReport } from '../../../shared/audit';
import type { AuditSource } from '@renderer/stations/audit/source';
import type { Disposition, RepairOutcome } from '@renderer/stations/code/proposal';
import type {
  Verdict,
  VerdictReason,
  VerdictTarget,
  VerdictValue,
} from '../../../shared/verdict';
import { currentFor } from '@renderer/stations/audit/reasons';
import { buildIterations, stepIteration } from '../../../shared/iteration';

/**
 * One store, one selection, one playhead (spec 4.1). The episode slice lives in
 * its own file because the table owns it; the shell owns the frame around it.
 */
export interface KeplerState extends EpisodeSlice, FossilSlice {
  station: StationId;
  tempo: Tempo;
  /**
   * The iteration every station is a view of, by id. Null until a person picks one, and
   * changing it changes all six surfaces at once — that is the whole point of the object.
   */
  iterationId: string | null;
  /** The audit a station renders, held here so the demo channel sets state rather than props. */
  audit: AuditReport | null;
  /** 'live' when the report came from a scan of this folder, 'recorded' when it did not. */
  auditSource: AuditSource;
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
  setIteration(iterationId: string | null): void;
  /**
   * Moves the global selection one iteration earlier or later, which is what comma and
   * period do at Fit tempo. Reading the index here rather than in the listener keeps the
   * one place that knows how an iteration is derived from where a keystroke happens to land.
   */
  stepSelection(direction: 1 | -1): void;
  setAudit(report: AuditReport | null, source?: AuditSource): void;
  setProposal(outcome: RepairOutcome | null): void;
  setProposalDisposition(disposition: Disposition | null): void;
  /** Records a judgement against the open folder, and keeps E2's row on return. */
  recordVerdict(input: {
    target: VerdictTarget;
    value: VerdictValue;
    reason: VerdictReason;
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

export const useKeplerStore = create<KeplerState>()(
  persist(
    (set, get) => ({
      ...createEpisodeSlice(set, get),
      ...createFossilSlice(set as (partial: Partial<FossilSlice>) => void),
      station: 'code',
      iterationId: null,
      tempo: 'take',
      audit: null,
      auditSource: null,
      proposal: null,
      proposalDisposition: null,
      verdicts: [],
      setStation: (station) => set({ station }),
      setIteration: (iterationId) => set({ iterationId }),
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
      setAudit: (audit, auditSource = null) => set({ audit, auditSource }),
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
