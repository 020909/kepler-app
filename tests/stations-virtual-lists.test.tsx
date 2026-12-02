// @vitest-environment jsdom
/**
 * Three lists that grow without a limit, and the number of nodes they are allowed to draw.
 *
 * A repository with ten thousand files, a record with ten thousand runs and a dataset with ten
 * thousand episodes are all normal on a real project, and a list that draws every row is a stall on
 * the first scroll. So each of the three renders the window its viewport can see: the test asserts
 * the count in the DOM rather than the time it took, because a count is the same number on a busy
 * laptop as on a quiet one and a millisecond is not.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { visibleWindow } from '../src/renderer/src/design/virtual-list.ts';
import { FileTree } from '../src/renderer/src/stations/code/FileTree.tsx';
import { IterationStrip } from '../src/renderer/src/components/IterationStrip.tsx';
import { EpisodeTable } from '../src/renderer/src/stations/episode/EpisodeTable.tsx';
import { useWorkbench } from '../src/renderer/src/state/workbench.ts';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import type { FossilIndexView } from '../src/shared/fossil.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TEN_THOUSAND = 10_000;

describe('the window arithmetic', () => {
  it('never draws more than the viewport plus its overscan, at any size', () => {
    for (const height of [120, 420, 900, 2000]) {
      const window = visibleWindow({ rowHeight: 22, overscan: 8, viewport: { offset: 0, height }, total: TEN_THOUSAND });
      expect(window.rows).toBeLessThanOrEqual(Math.ceil(height / 22) + 1 + 8 * 2);
      expect(window.totalHeight).toBe(TEN_THOUSAND * 22);
    }
  });
});

describe('ten thousand files', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    useWorkbench.setState({ root: null, tree: null });
  });

  it('draws a window of a ten thousand file tree, not the tree', async () => {
    const files = Array.from({ length: TEN_THOUSAND }, (_, index) => ({
      path: `src/file-${index}.py`,
      name: `file-${index}.py`,
      kind: 'file' as const,
      depth: 1,
    }));
    useWorkbench.setState({
      root: '/lab/robot',
      tree: { files, skipped: [], truncated: false },
    } as never);
    await act(async () => root.render(<FileTree />));
    const drawn = container.querySelectorAll('[data-project-file]').length;
    expect(container.querySelector('[data-project-files]')?.getAttribute('data-project-files')).toBe(String(TEN_THOUSAND));
    expect(drawn).toBeGreaterThan(0);
    expect(drawn, 'a window, not ten thousand rows').toBeLessThan(200);
  });
});

describe('ten thousand runs', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    useKeplerStore.setState({ fossils: { status: 'idle' }, claims: [], runs: [] } as never);
  });

  it('draws a window of a ten thousand run record', async () => {
    const evaluations = Array.from({ length: TEN_THOUSAND }, (_, index) => ({
      id: index + 1,
      attemptId: index + 1,
      file: `/lab/fossils/${index + 1}/eval.json`,
      rollouts: 40,
      successes: 28,
      rate: 70,
      seedMin: 1,
      seedMax: 40,
      seedsContiguous: true,
      checkpointId: null,
      evalSeconds: 12,
      statedRate: 70,
    }));
    const record: FossilIndexView = {
      root: '/lab/fossils',
      indexFile: '/lab/fossils/index.json',
      attempts: [],
      evaluations,
      files: [],
      notes: [],
      totals: { attempts: TEN_THOUSAND, evaluations: TEN_THOUSAND, rollouts: 400_000 },
    };
    useKeplerStore.setState({ fossils: { status: 'ready', index: record }, claims: [], runs: [] } as never);
    await act(async () => root.render(<IterationStrip />));
    const drawn = container.querySelectorAll('[data-iteration]').length;
    expect(drawn).toBeGreaterThan(0);
    expect(drawn, 'a window, not ten thousand rows').toBeLessThan(200);
  });
});

describe('ten thousand episodes', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('draws a window of a ten thousand episode dataset', async () => {
    const rows = Array.from({ length: TEN_THOUSAND }, (_, index) => ({
      index,
      task: 'pick the cube',
      length: 80,
      success: null,
      cameras: 0,
      initialState: null,
      revision: null,
      judgement: null,
    }));
    const viewport = { height: 420, rowHeight: 24 };
    await act(async () =>
      root.render(
        <EpisodeTable rows={rows} fps={30} order="index" selection={null} onSelect={() => undefined} onOrder={() => undefined} viewport={viewport} />,
      ),
    );
    const drawn = container.querySelectorAll('[data-episode]').length;
    expect(drawn).toBeGreaterThan(0);
    expect(drawn, 'a window, not ten thousand rows').toBeLessThan(200);
  });
});
