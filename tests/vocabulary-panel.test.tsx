import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectTree } from '../src/shared/project.ts';

/**
 * The panel a person reads: the reader's sentences in one band, and the two columns a divergence
 * sits between. The join itself is tested against files on disk; this is about what reaches the
 * screen — a sentence naming the position, a row carrying the highlight, and one line rather than
 * a table of ticks when the lists agree.
 */
vi.mock('@renderer/editor/monaco', () => {
  const model = { uri: { path: '' }, getValue: () => '', setValue: () => undefined, getLineCount: () => 1, dispose: () => undefined };
  const editor = {
    onDidChangeModelContent: () => ({ dispose: () => undefined }),
    onMouseDown: () => ({ dispose: () => undefined }),
    addAction: () => ({ dispose: () => undefined }),
    setModel: () => undefined,
    getModel: () => model,
    getPosition: () => ({ lineNumber: 1, column: 1 }),
    dispose: () => undefined,
    revealLineInCenterIfOutsideViewport: () => undefined,
    setPosition: () => undefined,
    focus: () => undefined,
    layout: () => undefined,
  };
  return {
    monaco: {
      editor: { create: () => editor, createModel: () => model, setModelMarkers: () => undefined },
      Uri: { file: (value: string) => ({ path: value }) },
      KeyMod: { CtrlCmd: 1 },
      KeyCode: { KeyS: 1, F12: 2 },
      MarkerSeverity: { Error: 8, Warning: 4 },
    },
    languageOf: () => 'yaml',
    EDITOR_FONT_SIZE: 12,
    EDITOR_FONT_FAMILY: 'monospace',
  };
});

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { Workbench } = await import('../src/renderer/src/stations/code/Workbench.tsx');
const { useWorkbench } = await import('../src/renderer/src/state/workbench.ts');

const ROOT = '/lab/arm';

const TREE: ProjectTree = { root: ROOT, files: [], truncated: false, skipped: [] };

function reading(overrides: Record<string, unknown> = {}) {
  return {
    rows: [
      { index: 1, joint: 'shoulder_pan', name: 'shoulder_pan', component: 'arm', agrees: true },
      { index: 2, joint: 'shoulder_lift', name: 'shoulder_pitch', component: 'arm', agrees: false },
      { index: 3, joint: 'aux_rail', name: null, component: null, agrees: true },
    ],
    width: 3,
    agrees: false,
    sentences: [
      'the slices describe two positions and the model has three joints, so aux_rail is in no component and a policy reading the sliced vector never sees it',
      '1 position disagrees between the model and the dataset: position 2 is `shoulder_pitch` in the dataset and `shoulder_lift` in the model',
    ],
    model: { source: 'urdf', joints: ['shoulder_pan', 'shoulder_lift', 'aux_rail'] },
    dataset: { names: ['shoulder_pan', 'shoulder_pitch'], width: 2 },
    modality: [{ name: 'arm', start: 0, end: 2 }],
    policyInputs: null,
    sources: [
      { path: `${ROOT}/robot/arm.urdf`, kind: 'model' },
      { path: `${ROOT}/data/pusht/meta/info.json`, kind: 'dataset' },
    ],
    ...overrides,
  };
}

describe('the vocabulary panel', () => {
  let container: HTMLDivElement;
  let root: Root;
  let joinVocabulary: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    joinVocabulary = vi.fn(async () => reading());
    (window as unknown as { kepler: unknown }).kepler = {
      projectTree: vi.fn(async () => TREE),
      joinVocabulary,
    };
    useWorkbench.setState({
      root: null,
      tree: null,
      treeRefusal: null,
      tabs: [],
      active: null,
      overrides: '',
      composed: null,
      composeRefusal: null,
      reveal: null,
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete (window as unknown as { kepler?: unknown }).kepler;
  });

  const settle = async (): Promise<void> => {
    await new Promise((resolve) => setTimeout(resolve, 5));
  };

  const open = async (): Promise<void> => {
    await act(async () => {
      window.localStorage.setItem('kepler.code.inspectorTab', 'words');
      root.render(<Workbench />);
      await Promise.resolve();
    });
    await act(async () => {
      await useWorkbench.getState().openProject(ROOT);
      await settle();
    });
  };

  it('asks the project once it has a folder, and prints every sentence', async () => {
    await open();
    expect(joinVocabulary).toHaveBeenCalledWith({ project: ROOT });
    const sentences = [...container.querySelectorAll('[data-vocabulary-sentence]')].map((node) => node.textContent ?? '');
    expect(sentences).toHaveLength(2);
    expect(sentences[1]).toContain('position 2 is `shoulder_pitch` in the dataset and `shoulder_lift` in the model');
    expect(container.querySelector('[data-vocabulary]')?.getAttribute('data-vocabulary')).toBe('disagrees');
  });

  it('highlights the row where the two lists differ and no other', async () => {
    await open();
    const rows = [...container.querySelectorAll('[data-vocabulary-row]')];
    expect(rows.map((row) => row.getAttribute('data-vocabulary-row'))).toEqual(['1', '2', '3']);
    expect(rows.map((row) => row.getAttribute('data-vocabulary-diverges'))).toEqual(['false', 'true', 'false']);
    const divergent = rows[1]?.textContent ?? '';
    expect(divergent).toContain('shoulder_pitch');
    expect(divergent).toContain('shoulder_lift');
  });

  it('says the lists agree in one line rather than drawing a table of ticks', async () => {
    joinVocabulary = vi.fn(async () => reading({ agrees: true, sentences: [], rows: [] }));
    (window as unknown as { kepler: unknown }).kepler = { projectTree: vi.fn(async () => TREE), joinVocabulary };
    await open();
    expect(container.querySelector('[data-vocabulary]')?.getAttribute('data-vocabulary')).toBe('agrees');
    expect(container.querySelector('[data-vocabulary-agrees]')?.textContent).toContain('every list agrees');
    expect(container.querySelectorAll('[data-vocabulary-row]')).toHaveLength(0);
    expect(container.querySelectorAll('.wb-vocabulary-band p')).toHaveLength(1);
  });

  it('shows a refusal instead of an empty table', async () => {
    joinVocabulary = vi.fn(async () => {
      throw new Error('the dataset at /lab/arm/data records no observation.state, so it states no state vocabulary');
    });
    (window as unknown as { kepler: unknown }).kepler = { projectTree: vi.fn(async () => TREE), joinVocabulary };
    await open();
    expect(container.querySelector('[data-vocabulary]')?.getAttribute('data-vocabulary')).toBe('refused');
    expect(container.querySelector('[data-vocabulary-refusal]')?.textContent).toContain('records no observation.state');
    expect(container.querySelectorAll('[data-vocabulary-row]')).toHaveLength(0);
  });
});
