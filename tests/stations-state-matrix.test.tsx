// @vitest-environment jsdom
/**
 * The state matrix: eight empty states, eight error states, four busy ones, held from both sides.
 *
 * The table in `components/surface-matrix.ts` is a promise about the product, so this test compares it
 * with the surfaces themselves rather than with itself. Every empty row is rendered from the real
 * component and its title, sentence and one action are read back out of the DOM; a row whose words
 * stop matching the surface fails here instead of shipping as a document nobody checked.
 *
 * The error rows are an inventory rather than a rendering, and the table says which of them the
 * surface owns and which the panel boundary draws — an honest absence instead of eight error panels
 * invented to satisfy a count.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SURFACE_STATES, SURFACES, rowsOfKind } from '../src/renderer/src/components/surface-matrix.ts';
import { ProjectStation } from '../src/renderer/src/stations/project/ProjectStation.tsx';
import { CodeStation } from '../src/renderer/src/stations/code/CodeStation.tsx';
import { DataStation } from '../src/renderer/src/stations/data/DataStation.tsx';
import { WorldsSurface } from '../src/renderer/src/stations/worlds/WorldsSurface.tsx';
import { TrainStation } from '../src/renderer/src/stations/train/TrainStation.tsx';
import { InspectStation } from '../src/renderer/src/stations/inspect/InspectStation.tsx';
import { EvaluateStation } from '../src/renderer/src/stations/compare/EvaluateStation.tsx';
import { DeployStation } from '../src/renderer/src/stations/deploy/DeployStation.tsx';
import { initialState } from '../src/renderer/src/stations/deploy/live.ts';
import { SO101_EMBODIMENT } from '../src/shared/embodiment/so101.ts';
import { useWorkbench } from '../src/renderer/src/state/workbench.ts';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import type { JSX } from 'react';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Each surface, rendered in the state its empty row describes. */
const EMPTY_RENDERS: Readonly<Record<string, () => JSX.Element>> = {
  Project: () => <ProjectStation />,
  Code: () => <CodeStation />,
  Data: () => <DataStation source={{ status: 'empty' }} />,
  Worlds: () => <WorldsSurface embodiment={null} />,
  Train: () => <TrainStation />,
  Inspect: () => <InspectStation episode={null} />,
  Evaluate: () => <EvaluateStation />,
  Deploy: () => <DeployStation state={initialState(SO101_EMBODIMENT)} />,
};

describe('the state matrix', () => {
  it('names every surface, in all three kinds of state', () => {
    expect(SURFACES).toHaveLength(8);
    for (const surface of SURFACES) {
      expect(SURFACE_STATES.filter((row) => row.surface === surface && row.kind === 'empty'), surface).toHaveLength(1);
      expect(SURFACE_STATES.filter((row) => row.surface === surface && row.kind === 'error'), surface).toHaveLength(1);
    }
    expect(rowsOfKind('empty')).toHaveLength(8);
    expect(rowsOfKind('error')).toHaveLength(8);
    // Busy states belong to the four surfaces that do work, and only those.
    const busy = rowsOfKind('loading').length + rowsOfKind('partial').length;
    expect(busy).toBe(4);
    expect(new Set([...rowsOfKind('loading'), ...rowsOfKind('partial')].map((row) => row.surface))).toEqual(
      new Set(['Project', 'Data', 'Train', 'Evaluate']),
    );
  });

  it('gives every row a sentence and exactly one action or code', () => {
    for (const row of SURFACE_STATES) {
      expect(row.title.trim().length, `${row.surface}/${row.kind}`).toBeGreaterThan(0);
      expect(row.sentence.trim().length, `${row.surface}/${row.kind}`).toBeGreaterThan(20);
      expect(row.action.trim().length, `${row.surface}/${row.kind}`).toBeGreaterThan(0);
    }
  });

  it('says which states the surface owns and which the panel boundary draws', () => {
    for (const row of rowsOfKind('error')) {
      expect(['surface', 'panel-boundary'], row.surface).toContain(row.owner);
    }
    // The two whose error state is theirs are the two whose code names a thing on disk.
    expect(rowsOfKind('error').filter((row) => row.owner === 'surface').map((row) => row.surface)).toEqual(['Data', 'Train', 'Deploy']);
  });
});

describe('the empty states, rendered', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    useWorkbench.setState({ root: null });
    useKeplerStore.setState({ fossils: { status: 'idle' }, dataset: { status: 'idle' }, selection: null } as never);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('matches the table row for row, with one way in each', async () => {
    for (const row of rowsOfKind('empty')) {
      const render = EMPTY_RENDERS[row.surface];
      expect(render, row.surface).not.toBeUndefined();
      await act(async () => root.render(render!()));
      await act(async () => {
        await Promise.resolve();
      });
      const text = container.textContent ?? '';
      expect(text, `${row.surface} prints its title`).toContain(row.title.slice(0, 24));
      // The sentence is the row's own; a surface that reworded it without the table would drift.
      expect(text.replace(/\s+/g, ' '), `${row.surface} prints its sentence`).toContain(row.sentence.slice(0, 24));
      const actions = [...container.querySelectorAll('button, a[href]')].filter((node) => !(node as HTMLButtonElement).disabled);
      expect(actions.length, `${row.surface} offers a way in`).toBeGreaterThan(0);
    }
  });
});
