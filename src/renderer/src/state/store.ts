import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { DEFAULT_THEME, type ThemeName } from '@renderer/design/tokens';
import { isStationId, isTempo, isThemeName, type StationId, type Tempo } from '@renderer/design/shell';

export interface KeplerState {
  theme: ThemeName;
  station: StationId;
  tempo: Tempo;
  setTheme(theme: ThemeName): void;
  toggleTheme(): void;
  setStation(station: StationId): void;
  setTempo(tempo: Tempo): void;
}

export const STORAGE_KEY = 'kepler.shell';

export const useKeplerStore = create<KeplerState>()(
  persist(
    (set) => ({
      theme: DEFAULT_THEME,
      station: 'code',
      tempo: 'take',
      setTheme: (theme) => set({ theme }),
      toggleTheme: () =>
        set((state) => ({
          theme: state.theme === 'dark' ? 'light' : 'dark',
        })),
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
        const candidate = persisted as Partial<Pick<KeplerState, 'theme' | 'station' | 'tempo'>>;
        const theme = isThemeName(candidate.theme) ? candidate.theme : current.theme;
        const station = isStationId(candidate.station) ? candidate.station : current.station;
        const tempo = isTempo(candidate.tempo) ? candidate.tempo : current.tempo;
        return { ...current, theme, station, tempo };
      },
      partialize: (state) => ({ theme: state.theme, station: state.station, tempo: state.tempo }),
    },
  ),
);
