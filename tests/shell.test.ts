import { beforeEach, describe, expect, it } from 'vitest';
import { STATION_IDS, STATIONS, stationById, TEMPOS } from '../src/renderer/src/design/shell.ts';
import { STORAGE_KEY, useKeplerStore } from '../src/renderer/src/state/store.ts';

describe('the six stations', () => {
  it('are permanent and in the spec order', () => {
    expect(STATIONS.map((station) => station.id)).toEqual([
      'code',
      'record',
      'train',
      'visualise',
      'replay',
      'evaluate',
    ]);
    expect(STATION_IDS).toHaveLength(6);
  });

  it('each give a reason rather than a blank panel', () => {
    for (const station of STATIONS) {
      expect(station.statement.length, station.id).toBeGreaterThan(20);
      expect(station.action.length, station.id).toBeGreaterThan(0);
      expect(station.arrivesAt.length, station.id).toBeGreaterThan(0);
    }
  });

  it('resolve by id, and refuse an id that is not one of the six', () => {
    expect(stationById('evaluate').title).toBe('Evaluate');
    expect(() => stationById('dashboard' as never)).toThrow(/Unknown station/);
  });

  it('carry two tempos and only two', () => {
    expect(TEMPOS).toEqual(['take', 'fit']);
  });
});

describe('the shell store', () => {
  beforeEach(() => {
    localStorage.clear();
    useKeplerStore.setState({ theme: 'dark', station: 'code', tempo: 'take' });
  });

  it('starts dark, on Code, on Take', () => {
    const state = useKeplerStore.getState();
    expect(state.theme).toBe('dark');
    expect(state.station).toBe('code');
    expect(state.tempo).toBe('take');
  });

  it('toggles the theme both ways', () => {
    useKeplerStore.getState().toggleTheme();
    expect(useKeplerStore.getState().theme).toBe('light');
    useKeplerStore.getState().toggleTheme();
    expect(useKeplerStore.getState().theme).toBe('dark');
  });

  it('moves between stations without losing the tempo', () => {
    useKeplerStore.getState().setTempo('fit');
    useKeplerStore.getState().setStation('visualise');
    const state = useKeplerStore.getState();
    expect(state.station).toBe('visualise');
    expect(state.tempo).toBe('fit');
  });

  it('persists the shell without persisting its actions', () => {
    useKeplerStore.getState().setStation('train');
    useKeplerStore.getState().setTheme('light');
    const raw = localStorage.getItem(STORAGE_KEY);
    expect(raw).toBeTruthy();
    const saved = JSON.parse(raw ?? '{}') as { state?: Record<string, unknown> };
    expect(saved.state).toEqual({ theme: 'light', station: 'train', tempo: 'take' });
  });

  it('restores a saved shell and discards a value an older build wrote', () => {
    const restore = useKeplerStore.persist.rehydrate;
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ state: { theme: 'light', station: 'nope', tempo: 'fit' }, version: 0 }),
    );
    void restore.call(useKeplerStore.persist);
    const state = useKeplerStore.getState();
    expect(state.theme).toBe('light');
    expect(state.station).toBe('code');
    expect(state.tempo).toBe('fit');
  });
});
