// @vitest-environment jsdom
/**
 * The four first states K15.20 was about, and the one thing each of their actions does.
 *
 * A shared empty state whose button does nothing is the same dead end as the sentence it replaced,
 * only tidier — and this build has already shipped exactly that defect once, when five "Open a
 * folder" buttons called a store *selector* instead of an action. So each button is pressed here and
 * the thing it claims to do is observed: the folder dialog is asked, the workbench holds the folder
 * that came back, and Home's example lands in the field.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StationSurface } from '../src/renderer/src/components/StationSurface.tsx';
import type { StationId } from '../src/renderer/src/design/shell.ts';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import { useWorkbench } from '../src/renderer/src/state/workbench.ts';
import { liberoIndex } from '../src/renderer/src/stations/episode/fixtures/libero.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('the shared empty state on the four stations that still drew their own', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    useKeplerStore.setState({ station: 'project', dataset: { status: 'idle' }, fossils: { status: 'idle' }, selection: null } as never);
    useWorkbench.setState({ root: null, tree: null, treeRefusal: null, tabs: [], active: null });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete (window as unknown as { kepler?: unknown }).kepler;
    useWorkbench.setState({ root: null });
  });

  const settle = async (): Promise<void> => {
    await act(async () => {
      await Promise.resolve();
    });
  };

  const press = async (station: StationId): Promise<HTMLButtonElement> => {
    useKeplerStore.setState({ station } as never);
    await act(async () => root.render(<StationSurface />));
    await settle();
    const button = container.querySelector('[data-empty-action]') as HTMLButtonElement | null;
    expect(button, `${station} offers the shared action`).not.toBeNull();
    return button as HTMLButtonElement;
  };

  for (const station of ['code', 'replay', 'evaluate'] as const) {
    it(`opens a folder from ${station}, through the one shared flow`, async () => {
      const openFolder = vi.fn(async () => '/lab');
      (window as unknown as { kepler: unknown }).kepler = {
        openFolder,
        openDataset: vi.fn(async () => liberoIndex()),
        // The three readers the shared flow drives, each answering the shape its surface reads: a
        // folder that is not a dataset, a record with no runs, and a tree with no files in it.
        fossilIndex: vi.fn(async () => ({ root: '/lab', indexFile: '', attempts: [], evaluations: [], files: [], notes: [], totals: { attempts: 0, evaluations: 0, rollouts: 0 } })),
        projectTree: vi.fn(async () => ({ root: '/lab', files: [], skipped: [], truncated: false })),
      };

      const button = await press(station);
      await act(async () => button.click());
      await settle();

      expect(openFolder, `${station} asked for a folder`).toHaveBeenCalledTimes(1);
      // The folder that came back is the folder the window holds: the read is the proof the action
      // acted rather than the button merely existing.
      expect(useWorkbench.getState().root, `${station} opened the folder it asked for`).toBe('/lab');
    });
  }

  it('puts an example in Home\'s field, so a first run is one press away', async () => {
    // Home needs no folder: the loop writes into the profile. Pressing the action must therefore
    // fill the composer rather than open a dialog nobody asked for.
    const openFolder = vi.fn(async () => '/lab');
    (window as unknown as { kepler: unknown }).kepler = { openFolder };

    // Home's empty state is its own hero: the question, one line, and the example chips under the
    // composer. A chip is the one press; it fills the field and runs nothing.
    useKeplerStore.setState({ station: 'loop' } as never);
    await act(async () => root.render(<StationSurface />));
    await settle();
    const button = container.querySelector('[data-loop-chip]') as HTMLButtonElement | null;
    expect(button, 'Home offers an example').not.toBeNull();
    await act(async () => button!.click());
    await settle();

    const field = container.querySelector('[data-loop-sentence]') as HTMLInputElement;
    expect(field.value.length).toBeGreaterThan(10);
    expect(openFolder).not.toHaveBeenCalled();
  });
});
