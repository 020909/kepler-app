/**
 * The shared open-folder flow, driven directly.
 *
 * This exists because the defect it covers came back once already wearing five different surfaces:
 * every empty state on the first screen called `openRoot`, which is a *selector* for the folder that
 * is already open, so on a fresh launch the one control a stranger meets returned `null` and changed
 * nothing. A single shared flow with no test is the same bug waiting to be reintroduced somewhere the
 * keymap does not reach, so the flow is asserted here rather than only through `Cmd O`.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { openFolderFlow } from '../src/renderer/src/state/open-folder.ts';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import { useWorkbench } from '../src/renderer/src/state/workbench.ts';
import { liberoIndex } from '../src/renderer/src/stations/episode/fixtures/libero.ts';

type Bridge = Record<string, unknown>;

function bridge(parts: Bridge): void {
  (window as unknown as { kepler: Bridge }).kepler = parts;
}

beforeEach(() => {
  useKeplerStore.setState({ dataset: { status: 'idle' }, selection: null, station: 'loop' });
  useWorkbench.setState({ root: null, tree: null, treeRefusal: null, tabs: [], active: null });
});

describe('the one way a folder gets opened', () => {
  it('reads the chosen folder through all three readers and lands where it read', async () => {
    const openDataset = vi.fn(async () => liberoIndex());
    const fossilIndex = vi.fn(async () => ({ root: '/lab', evaluations: [], log: [] }));
    const projectTree = vi.fn(async () => ({ root: '/lab', files: [] }));
    bridge({ openFolder: vi.fn(async () => '/lab'), openDataset, fossilIndex, projectTree });

    await openFolderFlow();

    expect(openDataset).toHaveBeenCalledWith('/lab');
    expect(fossilIndex).toHaveBeenCalledWith('/lab');
    expect(projectTree).toHaveBeenCalledWith('/lab');
    expect(useKeplerStore.getState().dataset.status).toBe('ready');
    // The folder that read as a dataset lands on the station that lists its episodes.
    expect(useKeplerStore.getState().station).toBe('visualise');
  });

  it('lands on the workbench when the folder is not a dataset, and says why on the dataset', async () => {
    const openDataset = vi.fn(async () => {
      throw new Error('meta/info.json is missing');
    });
    bridge({
      openFolder: vi.fn(async () => '/lab/policy'),
      openDataset,
      fossilIndex: vi.fn(async () => ({ root: '/lab/policy', evaluations: [], log: [] })),
      projectTree: vi.fn(async () => ({ root: '/lab/policy', files: [] })),
    });

    await openFolderFlow();

    const dataset = useKeplerStore.getState().dataset;
    expect(dataset.status).toBe('error');
    expect(dataset.status === 'error' ? dataset.reason : '').toContain('meta/info.json');
    // Not a dataset is not a failure: a folder of configs belongs on the Code station.
    expect(useKeplerStore.getState().station).toBe('code');
  });

  it('changes nothing when the dialog is cancelled', async () => {
    const openDataset = vi.fn(async () => liberoIndex());
    const fossilIndex = vi.fn(async () => ({ root: '/lab', evaluations: [], log: [] }));
    bridge({ openFolder: vi.fn(async () => null), openDataset, fossilIndex });

    await openFolderFlow();

    expect(openDataset).not.toHaveBeenCalled();
    expect(fossilIndex).not.toHaveBeenCalled();
    expect(useKeplerStore.getState().station).toBe('loop');
  });

  it('says so instead of doing nothing when this build has no folder dialog', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    bridge({});

    await openFolderFlow();

    expect(said).toHaveBeenCalledWith(expect.stringContaining('no folder dialog'));
    expect(useKeplerStore.getState().station).toBe('loop');
    said.mockRestore();
  });
});
