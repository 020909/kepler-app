import { create } from 'zustand';
import type { StationId } from '@renderer/design/shell';
import { useKeplerStore } from './store';

/**
 * Back and forward between pages, as Cursor's, Devin's and Antigravity's title bars have them
 * (⌘[ and ⌘] in Devin). A list of the stations visited, and where in it the window stands.
 */
interface HistoryState {
  readonly back: readonly StationId[];
  readonly forward: readonly StationId[];
}

export const useStationHistory = create<HistoryState>()(() => ({ back: [], forward: [] }));

let moving = false;
let watching = false;

/** One subscription for the life of the window: every station change that was not a step is a visit. */
export function ensureStationHistory(): void {
  if (watching) return;
  watching = true;
  useKeplerStore.subscribe((state, previous) => {
    if (state.station === previous.station || moving) return;
    useStationHistory.setState((history) => ({ back: [...history.back, previous.station].slice(-50), forward: [] }));
  });
}

function step(from: 'back' | 'forward'): void {
  const history = useStationHistory.getState();
  const list = history[from];
  const target = list[list.length - 1];
  if (target === undefined) return;
  const current = useKeplerStore.getState().station;
  const other = from === 'back' ? 'forward' : 'back';
  useStationHistory.setState({ [from]: list.slice(0, -1), [other]: [...history[other], current] } as Partial<HistoryState>);
  moving = true;
  try {
    useKeplerStore.getState().setStation(target);
  } finally {
    moving = false;
  }
}

export const goBack = (): void => step('back');
export const goForward = (): void => step('forward');
