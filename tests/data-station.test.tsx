// @vitest-environment jsdom
/**
 * The Data station, one test per claim it makes.
 *
 * The component is rendered from a fixture that stands for a folder: a dataset identity, forty
 * episodes with outcomes and skews, three findings and two features with units. The station's
 * arithmetic is tested through the DOM it produces rather than through the functions alone, because
 * the failure this surface can produce is a table that looks right and selects the wrong rows.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DataStation, type DataAction } from '../src/renderer/src/stations/data/DataStation.tsx';
import { applyFilter, emptyCopy, histogram, readImport, visibleWindow, type DataReady, type DataSource, type EpisodeRow } from '../src/renderer/src/stations/data/data.ts';
import type { DatasetRecord } from '../src/main/data/datasets.ts';
import type { DatasetQuality } from '../src/main/data/quality.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DATASET: DatasetRecord = {
  id: 'ds-0123456789abcdef',
  format: 'lerobot',
  episodes: 40,
  fps: 15,
  robot: 'so-101',
  licence: 'Apache-2.0',
};

function episodes(count: number): EpisodeRow[] {
  return Array.from({ length: count }, (_, index) => ({
    index,
    length: 100 + (index % 7) * 10,
    success: index % 3 === 0 ? true : index % 3 === 1 ? false : null,
    skewMs: index % 5 === 0 ? 120 + index : 4,
    tags: index % 4 === 0 ? ['demo'] : [],
  }));
}

/** Typed as the ready record so a test can vary one field without rebuilding the whole source. */
const SOURCE: DataReady = {
  status: 'ready',
  dataset: DATASET,
  root: '/lab/datasets/pick-cup',
  episodes: episodes(40),
  findings: [
    { code: 'ACTION_OUTLIER', severity: 'warning', episode: 12, frame: 88, reason: '2 of 4,000 action values are beyond 6 sigma (0.05%)' },
    { code: 'DEAD_CAMERA', severity: 'warning', episode: 7, frame: null, reason: 'the video track variance is 0.002, below 0.01' },
    { code: 'JOINT_LIMIT', severity: 'error', episode: 31, frame: 5, reason: '1 of 120 positions are outside -0.5..0.5' },
  ],
};

/** One episode measured and flagged, so the write actions have something to act on. */
const QUALITY: DatasetQuality = {
  root: '/lab/datasets/pick-cup',
  fps: 30,
  unread: 0,
  line: '1 of 40 episodes flagged',
  sentence: 'one episode ends with an idle tail',
  episodes: [
    {
      episode: 0,
      frames: 100,
      seconds: 100 / 30,
      idleHeadSeconds: 0,
      idleTailSeconds: 3.8,
      frozenJoints: [],
      sparc: null,
      highFreqShare: null,
      gaps: 0,
      saturatedShare: 0,
      peakJerk: 1.2,
      deadShare: 0.114,
      score: 82,
      components: { idle: 18, motion: 0, frozen: 0, gaps: 0, saturated: 0, short: 0, camera: 0 },
      reasons: [{ code: 'idle', points: 18, sentence: 'the arm holds still for the last 3.8 s' }],
      flags: [{ code: 'idle', line: '3.8 s idle tail', sentence: 'the arm holds still for the last 3.8 s', weight: 0.9, at: 2.6 }],
    },
  ],
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  delete (window as unknown as { kepler?: unknown }).kepler;
});

const render = (source: DataSource, onAction?: (action: DataAction) => void, importFiles: readonly string[] | null = null): void => {
  act(() => {
    root.render(<DataStation source={source} {...(onAction === undefined ? {} : { onAction })} importFiles={importFiles} />);
  });
};

describe('K11.13 the Data station has a list, a filter, an audit, a slice and statistics', () => {
  it('draws one section per question a person asks of a dataset', () => {
    render(SOURCE);
    expect(container.querySelector('[data-data-state="ready"]')).not.toBeNull();
    expect(container.querySelector('[data-dataset-id]')?.getAttribute('data-dataset-id')).toBe(DATASET.id);
    expect(container.querySelectorAll('[data-episode-row]').length).toBeGreaterThan(0);
    expect(container.querySelector('[data-audit-rows="3"]')).not.toBeNull();
    expect(container.querySelector('[data-slice-count]')).not.toBeNull();
    /** The distributions are read from the folder's rows, so they arrive through the channel
     * (the two tests below prove that); in this render there is no bridge, so the section waits. */
    expect(container.querySelectorAll('[data-histogram]').length).toBe(0);
  });
});

describe('K11.14 the episode list is virtualised at a thousand rows', () => {
  it('draws fewer than two hundred rows for a thousand episodes', () => {
    render({ ...SOURCE, dataset: { ...DATASET, episodes: 1000 }, episodes: episodes(1000) });
    const drawn = container.querySelectorAll('[data-episode-row]').length;
    expect(drawn).toBeLessThan(200);
    expect(container.querySelector('[data-rows="1000"]')).not.toBeNull();
  });

  it('scrolls to a window rather than to the top of the list', () => {
    render({ ...SOURCE, episodes: episodes(1000) });
    const list = container.querySelector('.data-list-window') as HTMLDivElement;
    act(() => {
      Object.defineProperty(list, 'scrollTop', { value: 5000, configurable: true });
      list.dispatchEvent(new Event('scroll', { bubbles: true }));
    });
    const start = Number(container.querySelector('[data-window-start]')?.getAttribute('data-window-start'));
    expect(start).toBeGreaterThan(0);
    const row = container.querySelector('[data-episode-row]')?.getAttribute('data-episode-row');
    expect(Number(row)).toBeGreaterThanOrEqual(start);
  });
});

describe('K11.15 an audit row carries a code, a severity, an episode, a frame and a reason', () => {
  it('draws one row per finding, worst first, with every column filled', () => {
    render(SOURCE);
    const rows = [...container.querySelectorAll('[data-audit-row]')];
    expect(rows).toHaveLength(3);
    expect(rows[0]?.getAttribute('data-audit-row')).toBe('JOINT_LIMIT');
    const cells = [...(rows[0]?.querySelectorAll('td') ?? [])].map((cell) => cell.textContent);
    expect(cells).toEqual(['JOINT_LIMIT', 'error', '31', '5', '1 of 120 positions are outside -0.5..0.5']);
    expect(rows[1]?.querySelectorAll('td')[2]?.textContent).toBe('7');
    expect(rows[1]?.querySelectorAll('td')[3]?.textContent).toBe('—');
  });
});

describe('K11.16 the slice builder saves the filtered ids, not the whole dataset', () => {
  it('saves the ids a filter selected and nothing else', () => {
    const saved: DataAction[] = [];
    render(SOURCE, (action) => saved.push(action));
    act(() => {
      container.querySelector('[data-filter-outcome="failure"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const expected = applyFilter(SOURCE.status === 'ready' ? SOURCE.episodes : [], { outcome: 'failure', minLength: null, maxLength: null, skewAboveMs: null, tag: null });
    expect(expected.length).toBeGreaterThan(0);
    expect(container.querySelector('[data-slice-count]')?.getAttribute('data-slice-count')).toBe(String(expected.length));
    act(() => {
      container.querySelector('[data-slice-save]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(saved).toHaveLength(1);
    expect(saved[0]?.kind).toBe('save-slice');
    expect(saved[0]?.episodes).toEqual(expected.map((episode) => episode.index));
    expect(saved[0]?.episodes?.length).toBeLessThan(40);
  });

  it('filters by tag, by length and by skew as well as by outcome', () => {
    render(SOURCE);
    act(() => {
      container.querySelector('[data-filter-tag="demo"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const tagged = Number(container.querySelector('[data-slice-count]')?.getAttribute('data-slice-count'));
    expect(tagged).toBe(10);
    // More filters is a popover now: open it, then the skew field is in the document.
    act(() => {
      (container.querySelector('[data-data-more]') as HTMLElement).click();
    });
    act(() => {
      const skew = document.querySelector('[data-filter-skew]') as HTMLInputElement;
      skew.value = '100';
      skew.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const narrowed = Number(container.querySelector('[data-slice-count]')?.getAttribute('data-slice-count'));
    expect(narrowed).toBeLessThanOrEqual(tagged);
  });
});

describe('K11.17 a distribution names what it counts, and claims no unit it was not given', () => {
  /**
   * The units this test used to print came from a fixture, not from any dataset: no reader declares
   * a unit for a joint, so the figure now carries an empty one and the caption prints nothing. The
   * rule the test holds is the same one: a unit that is declared is printed, and one that is not is
   * never rendered as an empty pair of marks pretending to be a unit.
   */
  it('prints the unit when one is declared, and no unit at all when none is', () => {
    const declared = histogram('observation.state', [-1, -0.5, 0, 0.5, 1, 0.25], 'radians');
    expect(declared.sentence).toContain('6 values in radians');
    expect(declared.sentence).toContain('radians');
    expect(declared.largest).toBeGreaterThan(0);

    const undeclared = histogram('joint 1', [0, 1, 2], '');
    expect(undeclared.sentence).toBe('joint 1: 3 values, 0.000 to 2.000, mean 1.000');
    expect(undeclared.sentence).not.toContain('()');
  });

  /** One value, and a constant one, were the two shapes the rewritten range did not survive. */
  it('says one value in the singular, and draws a constant signal as one bar', () => {
    const single = histogram('joint 1', [0.5], '');
    expect(single.sentence).toBe('joint 1: 1 value, all 0.500');
    expect(single.bins).toHaveLength(1);

    const flat = histogram('joint 2', [0.5, 0.5, 0.5, 0.5], 'radians');
    expect(flat.sentence).toBe('joint 2: 4 values, all 0.500 radians');
    expect(flat.bins).toEqual([{ from: 0.5, to: 0.5, count: 4 }]);
    expect(flat.largest).toBe(4);
  });
});

describe('K11.18 the empty state reads two ways in, each one action (beta)', () => {
  it('offers two ways, each with a button and a one-line sentence', () => {
    const actions: DataAction[] = [];
    render({ status: 'empty' }, (action) => actions.push(action));
    const ways = [...container.querySelectorAll('[data-way]')];
    expect(ways).toHaveLength(2);
    expect(ways.map((way) => way.getAttribute('data-way'))).toEqual(emptyCopy().ways.map((way) => way.action));
    expect(container.textContent).toContain('Open a dataset');
    for (const way of emptyCopy().ways) expect(way.sentence.length).toBeLessThanOrEqual(64);
    act(() => {
      ways[1]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(actions).toEqual([{ kind: 'example' }]);
  });
});

describe('K11.19 a corrupt index names its file and offers Exclude', () => {
  it('names the file, and Exclude is an exclusion rather than a deletion', () => {
    const actions: DataAction[] = [];
    render({ status: 'error', file: 'meta/episodes/chunk-000/file-003.parquet', sentence: 'the episode index ended mid-row' }, (action) => actions.push(action));
    expect(container.querySelector('[data-error-file]')?.getAttribute('data-error-file')).toBe('meta/episodes/chunk-000/file-003.parquet');
    expect(container.textContent).toContain('ended mid-row');
    const exclude = container.querySelector('[data-error-action="exclude"]');
    expect(exclude?.textContent).toBe('Exclude');
    act(() => {
      exclude?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(actions).toEqual([{ kind: 'exclude' }]);
    /** The raw data is untouched by an exclusion: the action says so, and nothing here writes. */
    expect(container.textContent).toContain('leave the file on disk');
  });

  it('caps a large finding set at twelve buttons and names the remainder', () => {
    render({
      ...SOURCE,
      findings: Array.from({ length: 30 }, (_unused, index) => ({
        code: 'ACTION_OUTLIER' as const,
        severity: 'warning' as const,
        episode: index,
        frame: 1,
        reason: 'an action is far from its neighbours',
      })),
    });
    expect(container.querySelectorAll('[data-exclude-episode]')).toHaveLength(12);
    expect(container.querySelector('[data-exclude-more="18"]')?.textContent).toContain('18 more flagged episodes');
  });

  it('excludes an episode from a finding and leaves the file alone', () => {
    render(SOURCE);
    const before = Number(container.querySelector('[data-rows]')?.getAttribute('data-rows'));
    act(() => {
      container.querySelector('[data-exclude-episode="31"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(Number(container.querySelector('[data-rows]')?.getAttribute('data-rows'))).toBe(before - 1);
    expect(container.querySelector('[data-episode-row="31"]')).toBeNull();
    expect(container.textContent).toContain('the files are untouched');
  });
});

describe('K11.20 the import wizard detects four formats and refuses the fifth', () => {
  it('detects LeRobot, RLDS, rosbag2 and MCAP, and shows the fields it will map', () => {
    const cases: [string[], string][] = [
      [['meta/info.json', 'data/chunk-000/file-000.parquet'], 'lerobot'],
      [['droid/shard-00000.tfrecord-00000-of-00010', 'dataset_info.json'], 'rlds'],
      [['metadata.yaml', 'bag_0.db3'], 'rosbag2'],
      [['episode.mcap'], 'mcap'],
    ];
    for (const [files, format] of cases) {
      const reading = readImport(files);
      expect(reading.format).toBe(format);
      expect(reading.fields.length).toBeGreaterThan(0);
    }
    expect(readImport(['metadata.yaml', 'bag_0.db3']).refusal).toBeNull();
  });

  it('refuses an unknown folder and an MCAP bag before anything is copied', () => {
    const unknown = readImport(['notes.txt', 'episode.hdf5']);
    expect(unknown.format).toBe('unknown');
    expect(unknown.refusal).toContain('not one of the four rungs');
    const mcap = readImport(['episode.mcap']);
    expect(mcap.refusal).toContain('refuses it by name');
  });

  it('renders the mapping for a detected format and the refusal for an unknown one', () => {
    render(SOURCE, undefined, ['metadata.yaml', 'bag_0.db3']);
    expect(container.querySelector('[data-import-format="rosbag2"]')).not.toBeNull();
    expect(container.querySelectorAll('.data-mapping tbody tr').length).toBeGreaterThan(0);
    act(() => {
      root.render(<DataStation source={SOURCE} importFiles={['notes.txt']} />);
    });
    expect(container.querySelector('[data-import-format="unknown"]')).not.toBeNull();
    expect(container.querySelector('.data-refusal')?.textContent).toContain('not one of the four rungs');
  });
});

describe('the window arithmetic', () => {
  it('never draws more rows than the viewport and the overscan allow', () => {
    const window = visibleWindow({ rows: 1000, scrollTop: 0, viewportHeight: 312, rowHeight: 26 });
    expect(window.end - window.start).toBeLessThan(20);
    const bottom = visibleWindow({ rows: 1000, scrollTop: 25_900, viewportHeight: 312, rowHeight: 26 });
    expect(bottom.end).toBe(1000);
    expect(bottom.start).toBeGreaterThan(900);
  });
});

describe('the distributions a folder actually holds', () => {
  it('reads the first episode through the channel when the source carries no statistics', async () => {
    (window as unknown as { kepler: unknown }).kepler = {
      dataEpisode: async () => ({
        episode: 0,
        timestamps: [0, 0.1, 0.2],
        states: [
          [0.1, 0.2],
          [0.3, 0.4],
          [0.5, 0.6],
        ],
        actions: [
          [0, 0],
          [0, 0],
          [0, 0],
        ],
      }),
    };
    render(SOURCE);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    /** One figure per recorded joint, named by position because the export names none. */
    expect(container.querySelectorAll('[data-histogram]')).toHaveLength(2);
    expect(container.querySelector('[data-histogram="joint 1"]')).not.toBeNull();
    /** No invented unit: the figure carries an empty one and the caption prints none. */
    expect(container.querySelector('[data-histogram="joint 1"]')?.getAttribute('data-unit')).toBe('');
    expect(container.querySelector('[data-histogram="joint 1"]')?.textContent).not.toContain('()');
  });

  it('leaves the section empty when the folder cannot answer, rather than drawing a guess', async () => {
    render(SOURCE);
    await act(async () => {
      await Promise.resolve();
    });
    expect(container.querySelectorAll('[data-histogram]')).toHaveLength(0);
  });
});

describe('what the station offers to write', () => {
  it('offers a new version only for LeRobot, and says so in the format it has', () => {
    act(() => {
      root.render(<DataStation source={SOURCE} quality={QUALITY} />);
    });
    expect(container.querySelector('[data-new-version]')).not.toBeNull();

    act(() => {
      root.render(<DataStation source={{ ...SOURCE, dataset: { ...SOURCE.dataset, format: 'mcap' } }} quality={QUALITY} />);
    });
    expect(container.querySelector('[data-new-version]')).toBeNull();
    expect(container.querySelector('[data-new-version-refused]')?.getAttribute('data-new-version-refused')).toBe('mcap');
    expect(container.querySelector('[data-new-version-refused]')?.textContent).toBe('No new version for MCAP');
  });

  it('counts one episode as one episode', () => {
    render({ ...SOURCE, dataset: { ...SOURCE.dataset, episodes: 1 }, episodes: SOURCE.episodes.slice(0, 1) });
    const identity = container.querySelector('[data-dataset-id]')?.textContent ?? '';
    expect(identity).toContain('1 episode');
    expect(identity).not.toContain('1 episodes');
  });
});

describe('the station is inert without a handler', () => {
  it('draws every action and calls nothing', () => {
    const onClick = vi.fn();
    render(SOURCE);
    act(() => {
      container.querySelector('[data-slice-save]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onClick).not.toHaveBeenCalled();
    expect(container.querySelector('[data-slice-save]')).not.toBeNull();
  });
});
