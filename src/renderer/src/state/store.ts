import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { isStationId, isTempo, type StationId, type Tempo } from '@renderer/design/shell';

export interface KeplerState {
  station: StationId;
  tempo: Tempo;
  setStation(station: StationId): void;
  setTempo(tempo: Tempo): void;
}

export const STORAGE_KEY = 'kepler.shell';

export const useKeplerStore = create<KeplerState>()(
  persist(
    (set) => ({
      station: 'code',
      tempo: 'take',
      setStation: (station) => set({ station }),
      setTempo: (tempo) => set({ tempo }),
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
