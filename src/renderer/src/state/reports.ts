import { create } from 'zustand';
import type { StationId } from '@renderer/design/shell';

/**
 * What a station has to report, said by the station that knows.
 *
 * The rail's pip is three pixels and it means "there is something here" — a fit running, a capture
 * session attached, a claim unsigned. None of those facts live in the shell: each one is known by
 * the body that is doing it, and a rail that guessed from `is anything in the store` would light
 * every pip on every folder. So a station reports, and the rail renders what was reported. A
 * station that goes quiet clears its own pip on unmount, so a pip cannot outlive the thing it named.
 */
export type PipKind = 'fit' | 'capture' | 'claim';

export interface ReportsState {
  readonly pips: Partial<Record<StationId, PipKind>>;
  report(station: StationId, kind: PipKind | null): void;
}

export const useReports = create<ReportsState>((set) => ({
  pips: {},
  report(station, kind) {
    set((state) => {
      const pips = { ...state.pips };
      if (kind === null) delete pips[station];
      else pips[station] = kind;
      return { pips };
    });
  },
}));
