import { beforeEach, describe, expect, it } from 'vitest';
import { STATION_IDS, STATIONS, stationById, TEMPOS } from '../src/renderer/src/design/shell.ts';
import { STORAGE_KEY, useKeplerStore } from '../src/renderer/src/state/store.ts';

describe('the stations', () => {
  it('are permanent and in the spec order, with the loop last because it composes them', () => {
    expect(STATIONS.map((station) => station.id)).toEqual([
      'project',
      'code',
      'record',
      'train',
      'data',
      'visualise',
      'replay',
      'evaluate',
      'loop',
    ]);
    expect(STATION_IDS).toHaveLength(9);
  });

  it('each give a reason rather than a blank panel', () => {
    for (const station of STATIONS) {
      expect(station.statement.length, station.id).toBeGreaterThan(20);
      expect(station.action.length, station.id).toBeGreaterThan(0);
      expect(station.arrivesAt.length, station.id).toBeGreaterThan(0);
    }
  });

  it('resolve by id, and refuse an id that is not one of the nine', () => {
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
    useKeplerStore.setState({ station: 'code', tempo: 'take' });
  });

  it('opens on the loop, on Take', () => {
    // The initial state rather than whatever this file set last: the application's first screen is
    // the sentence field, and a person should not have to find the product on a rail.
    const initial = useKeplerStore.getInitialState();
    expect(initial.station).toBe('loop');
    expect(initial.tempo).toBe('take');
  });

  it('moves between stations without losing the tempo', () => {
    useKeplerStore.getState().setTempo('fit');
    useKeplerStore.getState().setStation('visualise');
    const state = useKeplerStore.getState();
    expect(state.station).toBe('visualise');
    expect(state.tempo).toBe('fit');
  });

  it('persists the shell without persisting its actions and without a theme', () => {
    useKeplerStore.getState().setStation('train');
    const raw = localStorage.getItem(STORAGE_KEY);
    expect(raw).toBeTruthy();
    const saved = JSON.parse(raw ?? '{}') as { state?: Record<string, unknown> };
    expect(saved.state).toEqual({ station: 'train', tempo: 'take' });
    expect(Object.keys(saved.state ?? {})).not.toContain('theme');
  });

  it('restores a saved shell and discards a value an older build wrote', () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ state: { station: 'nope', tempo: 'fit' }, version: 0 }),
    );
    void useKeplerStore.persist.rehydrate();
    const state = useKeplerStore.getState();
    // An unknown station is discarded and the store keeps the one it already had (`code` here,
    // from this file's own setup), rather than being handed an id no body answers.
    expect(state.station).toBe('code');
    expect(state.tempo).toBe('fit');
  });
});