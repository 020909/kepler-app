import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Rail } from '../src/renderer/src/components/Rail.tsx';
import { ClaimFiling } from '../src/renderer/src/stations/brief/ClaimFiling.tsx';
import { StationSurface } from '../src/renderer/src/components/StationSurface.tsx';
import { availabilityOf, availabilityStateOf } from '../src/renderer/src/design/availability.ts';
import { STATION_IDS } from '../src/renderer/src/design/shell.ts';
import { commandFor } from '../src/renderer/src/state/keys.ts';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import { useReports } from '../src/renderer/src/state/reports.ts';
import type { DatasetIndex } from '../src/shared/lerobot.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROOT = '/lab/lerobot/pusht';

const INDEX: DatasetIndex = {
  root: ROOT,
  info: {
    codebaseVersion: 'v3.0',
    robotType: 'koch',
    totalEpisodes: 2,
    totalFrames: 200,
    totalTasks: 1,
    chunksSize: 1000,
    fps: 30,
    dataPath: 'data/chunk-{chunk}/{file}.parquet',
    videoPath: null,
    splits: {},
    features: {},
    videoKeys: [],
  },
  episodes: [
    { index: 0, length: 100, tasks: ['put the cube in the box'], datasetFrom: 0, datasetTo: 99, dataChunk: 0, dataFile: 0, videos: {} as never },
  ],
  tasks: ['put the cube in the box'],
  dataFiles: [],
  episodeFiles: [],
};

const ROWS = INDEX.episodes.map((episode) => ({
  index: episode.index,
  length: episode.length,
  tasks: episode.tasks,
  task: episode.tasks[0] ?? '',
  seed: null,
  success: null,
  coverage: null,
}));

function idle(): void {
  useKeplerStore.setState({ dataset: { status: 'idle' }, fossils: { status: 'idle' } });
}

describe('a station that is dark says why', () => {
  it('has a sentence and a way in for every dark station, and no sentence for a live one', () => {
    const state = availabilityStateOf(
      {
        fossils: { status: 'idle' },
        dataset: { status: 'idle' },
        verdicts: [],
      } as never,
      null,
    );
    for (const station of ['code', 'train', 'visualise', 'replay', 'evaluate'] as const) {
      const one = availabilityOf(station, state);
      expect(one.live).toBe(false);
      expect(one.reason).not.toBeNull();
      expect(one.reason).toContain('no ');
    }
    // The record is live: its board renders, its `connect rig` button works against the simulator,
    // and `Cmd 2` opens it. It used to be greyed out as waiting for step 18's robot agent, which
    // greyed out a station that functions. What it needs once it is open belongs in the station.
    const record = availabilityOf('record', state);
    expect(record.live).toBe(true);
    expect(record.reason).toBeNull();
  });

  it('makes Visualise live when a dataset is open, and Evaluate when the folder holds an evaluation', () => {
    useKeplerStore.setState({ dataset: { status: 'ready', index: INDEX, revision: 'v3.0', episodes: ROWS, rows: ROWS } });
    const withData = availabilityStateOf(useKeplerStore.getState(), null);
    expect(availabilityOf('visualise', withData).live).toBe(true);
    expect(availabilityOf('visualise', withData).reason).toBeNull();
    expect(availabilityOf('evaluate', withData).live).toBe(false);
    expect(availabilityOf('evaluate', withData).reason).toContain('no evaluation of the selected iteration yet');
  });

  it('tells the two Replay reasons apart', () => {
    const none = availabilityStateOf({ fossils: { status: 'idle' }, dataset: { status: 'idle' }, verdicts: [] } as never, null);
    expect(availabilityOf('replay', none).reason).toContain('no evaluation is in this folder');
    const some = availabilityStateOf(
      {
        fossils: {
          status: 'ready',
          root: ROOT,
          index: {
            root: ROOT,
            attempts: [],
            evaluations: [
              {
                id: 1,
                attemptId: 1,
                file: 'a.json',
                rollouts: 10,
                successes: 5,
                rate: 50,
                seedMin: 100,
                seedMax: 109,
                seedsContiguous: true,
                checkpointId: null,
                evalSeconds: 1,
                statedRate: null,
              },
            ],
            files: [],
            notes: [],
            totals: { attempts: 0, evaluations: 1, rollouts: 10 },
            indexFile: 'i.json',
            ms: 1,
          },
        },
        dataset: { status: 'idle' },
        verdicts: [],
      } as never,
      null,
    );
    expect(availabilityOf('replay', some).reason).toContain('no two evaluations here are one seed range and its prefix');
    expect(availabilityOf('evaluate', some).live).toBe(true);
  });
});

describe('W is Replay’s second mode, and only once a judgement exists', () => {
  it('is not a command before anything has been judged', () => {
    expect(commandFor({ key: 'w' }, { station: 'evaluate', tempo: 'fit', typing: false, verdicts: 0 })).toBeNull();
  });

  it('opens it after a judgement is recorded', () => {
    expect(commandFor({ key: 'w' }, { station: 'evaluate', tempo: 'fit', typing: false, verdicts: 1 })).toEqual({
      kind: 'replay-debug',
    });
  });

  it('stays out of the way of a person typing', () => {
    expect(commandFor({ key: 'w' }, { station: 'evaluate', tempo: 'fit', typing: true, verdicts: 3 })).toBeNull();
  });
});

describe('the rail', () => {
  let container: HTMLDivElement;
  let root: Root;

  const settle = async (): Promise<void> => {
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
  };

  const station = (id: string): HTMLButtonElement =>
    container.querySelector(`[data-station="${id}"]`) as HTMLButtonElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    idle();
    useReports.setState({ pips: {} });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    idle();
    useReports.setState({ pips: {} });
  });

  it('dims a station whose context is not there, and keeps it clickable', async () => {
    act(() => root.render(<Rail />));
    await settle();
    expect(station('visualise').getAttribute('data-live')).toBe('no');
    expect(station('visualise').getAttribute('aria-disabled')).toBe('true');
    expect(station('visualise').disabled).toBe(false);
  });

  it('raises the sentence the dimming asks for, on hover and on focus', async () => {
    act(() => root.render(<Rail />));
    await settle();
    await act(async () => {
      station('visualise').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      await Promise.resolve();
    });
    await settle();
    expect(container.querySelector('[data-rail-reason]')?.textContent).toContain('no dataset is open');
    await act(async () => {
      station('visualise').dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
      station('evaluate').dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      await Promise.resolve();
    });
    await settle();
    expect(container.querySelector('[data-rail-reason]')?.textContent).toContain('no evaluation of the selected iteration yet');
  });

  it('says nothing when a live station is hovered, because a tooltip on working machinery is noise', async () => {
    useKeplerStore.setState({ dataset: { status: 'ready', index: INDEX, revision: 'v3.0', episodes: ROWS, rows: ROWS } });
    act(() => root.render(<Rail />));
    await settle();
    await act(async () => {
      station('visualise').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      await Promise.resolve();
    });
    await settle();
    expect(container.querySelector('[data-rail-reason]')).toBeNull();
  });

  it('draws the pip only for the station that reported one', async () => {
    act(() => root.render(<Rail />));
    await settle();
    expect(container.querySelectorAll('.rail-pip')).toHaveLength(0);
    await act(async () => {
      useReports.getState().report('train', 'fit');
      await Promise.resolve();
    });
    await settle();
    const pips = container.querySelectorAll('.rail-pip');
    expect(pips).toHaveLength(1);
    expect(station('train').getAttribute('data-pip')).toBe('fit');
    expect(station('evaluate').getAttribute('data-pip')).toBe('none');
  });
});

describe('the record is a layer over the window', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    idle();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    idle();
  });

  it('keeps the station it covers underneath, and draws nothing of its own', async () => {
    useKeplerStore.getState().setStation('visualise');
    useKeplerStore.getState().setStation('record');
    await act(async () => {
      root.render(<StationSurface />);
      await Promise.resolve();
    });
    const layer = container.querySelector('[data-record-layer="record"]');
    expect(layer).not.toBeNull();
    expect(layer?.getAttribute('data-record-behind')).toBe('visualise');
    // The station it covers is still there, marked as the one underneath.
    expect(container.querySelector('.record-under')).not.toBeNull();
    // And it draws the rig's board rather than a waiting block: the layer's content is the panel a
    // person presses `connect rig` on.
    expect(layer?.querySelector('[data-layer="record"] [data-rig-panel]')).not.toBeNull();
  });
});

describe('a station that reports lights its own pip', () => {
  let container: HTMLDivElement;
  let root: Root;

  const settle = async (): Promise<void> => {
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
  };

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    idle();
    useReports.setState({ pips: {} });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    idle();
    useReports.setState({ pips: {} });
    delete (window as unknown as { kepler?: unknown }).kepler;
  });

  it('reports an unsigned claim from the surface that knows, and clears it when the claim is written', async () => {
    const incomplete = {
      claim: {
        version: 1,
        id: 'blake3-9f2c41ab77de1a',
        writtenAt: '2026-11-25T20:41:00.000Z',
        pins: [],
        missing: ['policy', 'checkpoint'],
        status: 'incomplete',
        number: null,
        design: null,
        referenceSetRoot: null,
        assisted_by: null,
        proposals: [],
        incompleteReason: 'this claim is missing 2 pins',
        exclusions: [],
        exclusionsSentence: null,
      },
      path: null,
      ledger: '/lab/kepler-lab/.kepler/claims.jsonl',
      refused: true,
    };
    (window as unknown as { kepler: unknown }).kepler = { fileClaim: async () => incomplete };
    useKeplerStore.setState({
      fossils: {
        status: 'ready',
        root: '/lab/kepler-lab',
        index: {
          root: '/lab/kepler-lab',
          attempts: [],
          evaluations: [],
          files: [],
          notes: [],
          totals: { attempts: 0, evaluations: 0, rollouts: 0 },
          indexFile: '',
          ms: 1,
        },
      },
    });
    act(() => root.render(<ClaimFiling />));
    await settle();
    expect(useReports.getState().pips.evaluate).toBeUndefined();
    await act(async () => {
      (container.querySelector('[data-claim-file]') as HTMLButtonElement).click();
      await Promise.resolve();
      await Promise.resolve();
    });
    await settle();
    expect(useReports.getState().pips.evaluate).toBe('claim');
  });

  it('declares the accelerator the keymap honours, on the button it opens', async () => {
    act(() => root.render(<Rail />));
    await settle();
    const button = (id: string): HTMLButtonElement => container.querySelector(`[data-station="${id}"]`) as HTMLButtonElement;
    STATION_IDS.forEach((id, index) => {
      const digit = String(index + 1);
      // The two sides of one contract: what the button tells assistive technology, and what the
      // keymap does with that keystroke. A rail that advertised a digit the keymap does not answer
      // is the same defect as a keymap nobody can find.
      expect(button(id).getAttribute('aria-keyshortcuts')).toBe(`Meta+${digit} Control+${digit}`);
      expect(commandFor({ key: digit, metaKey: true }, { station: 'loop', tempo: 'take', typing: false })).toEqual({
        kind: 'station',
        station: id,
      });
    });
  });
});
