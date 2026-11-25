import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { isStationId, isTempo, type StationId, type Tempo } from '@renderer/design/shell';
import { createEpisodeSlice, type EpisodeSlice } from '@renderer/state/episodes';
import { createFossilSlice, type FossilSlice } from '@renderer/state/fossils';
import type { AuditReport } from '../../../shared/audit';
import type { AuditSource } from '@renderer/stations/audit/source';
import type { Disposition, RepairOutcome } from '@renderer/stations/code/proposal';

/**
 * One store, one selection, one playhead (spec 4.1). The episode slice lives in
 * its own file because the table owns it; the shell owns the frame around it.
 */
export interface KeplerState extends EpisodeSlice, FossilSlice {
  station: StationId;
  tempo: Tempo;
  /** The audit a station renders, held here so the demo channel sets state rather than props. */
  audit: AuditReport | null;
  /** 'live' when the report came from a scan of this folder, 'recorded' when it did not. */
  auditSource: AuditSource;
  /** The proposal the Code station shows, and what a person did about it. */
  proposal: RepairOutcome | null;
  proposalDisposition: Disposition | null;
  setStation(station: StationId): void;
  setTempo(tempo: Tempo): void;
  setAudit(report: AuditReport | null, source?: AuditSource): void;
  setProposal(outcome: RepairOutcome | null): void;
  setProposalDisposition(disposition: Disposition | null): void;
}

export const STORAGE_KEY = 'kepler.shell';

export const useKeplerStore = create<KeplerState>()(
  persist(
    (set, get) => ({
      ...createEpisodeSlice(set, get),
      ...createFossilSlice(set as (partial: Partial<FossilSlice>) => void),
      station: 'code',
      tempo: 'take',
      audit: null,
      auditSource: null,
      proposal: null,
      proposalDisposition: null,
      setStation: (station) => set({ station }),
      setTempo: (tempo) => set({ tempo }),
      setAudit: (audit, auditSource = null) => set({ audit, auditSource }),
      setProposal: (proposal) => set({ proposal, proposalDisposition: null }),
      setProposalDisposition: (proposalDisposition) => set({ proposalDisposition }),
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
      partialize: (state) => ({ station: state.station, tempo: state.tempo }),
    },
  ),
);
