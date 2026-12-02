import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComposedConfig } from '../src/shared/config.ts';
import type { ProjectTree } from '../src/shared/project.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * The workbench's person path: open a folder, click a config, read a value that came from a
 * defaults entry, and click that row to land on the line that wrote it.
 *
 * Monaco is mocked, and only Monaco: the file system, the resolver and the composition are
 * the channels under test, and a fake editor would be the wrong thing to assert about in a
 * DOM test anyway. The bridge calls are spies, so the test fails if a fixture ever stands in
 * for a channel a person's click reaches.
 */
const mocked = vi.hoisted(() => ({ actions: [] as string[], models: [] as string[], editors: 0 }));

vi.mock('@renderer/editor/monaco', () => {
  const model = {
    uri: { path: '' },
    getValue: () => '',
    setValue: () => undefined,
    getLineCount: () => 40,
    dispose: () => undefined,
  };
  const editor = {
    onDidChangeModelContent: () => ({ dispose: () => undefined }),
    onMouseDown: () => ({ dispose: () => undefined }),
    getPosition: () => ({ lineNumber: 1, column: 1 }),
    addAction: (action: { id: string }) => {
      mocked.actions.push(action.id);
      return { dispose: () => undefined };
    },
    setModel: () => undefined,
    getModel: () => model,
    dispose: () => undefined,
    revealLineInCenterIfOutsideViewport: () => undefined,
    setPosition: () => undefined,
    focus: () => undefined,
    layout: () => undefined,
  };
  return {
    monaco: {
      editor: {
        create: () => {
          mocked.editors += 1;
          return editor;
        },
        createModel: (text: string) => {
          mocked.models.push(text);
          return model;
        },
        setModelMarkers: () => undefined,
      },
      Uri: { file: (value: string) => ({ path: value }) },
      KeyMod: { CtrlCmd: 1 },
      KeyCode: { KeyS: 1, F12: 2 },
      MarkerSeverity: { Error: 8 },
    },
    languageOf: () => 'yaml',
    EDITOR_FONT_SIZE: 12,
    EDITOR_FONT_FAMILY: 'monospace',
  };
});

const { Workbench } = await import('../src/renderer/src/stations/code/Workbench.tsx');
const { useWorkbench } = await import('../src/renderer/src/state/workbench.ts');

const ROOT = '/lab/diffusion_policy';
const CONFIG = `${ROOT}/config/train.yaml`;
const DEFAULTS = `${ROOT}/config/real_pusht_image.yaml`;

const TREE: ProjectTree = {
  root: ROOT,
  files: [
    { path: `${ROOT}/config`, name: 'config', kind: 'dir', depth: 0 },
    { path: CONFIG, name: 'train.yaml', kind: 'file', depth: 1 },
    { path: DEFAULTS, name: 'real_pusht_image.yaml', kind: 'file', depth: 1 },
  ],
  truncated: false,
  skipped: [],
};

const TEXT: Record<string, string> = {
  [CONFIG]: 'defaults:\n  - task: real_pusht_image\n\nhorizon: 16\n',
  [DEFAULTS]: 'name: real_image\n\nhorizon: ${horizon}\n',
};

function composed(overrides: string[] = []): ComposedConfig {
  const moved = overrides.includes('--horizon');
  return {
    file: CONFIG,
    entries: [
      {
        path: 'task.name',
        fileValue: 'real_image',
        resolvedValue: 'real_image',
        source: 'file',
        origin: 'task: real_pusht_image',
        sourceFile: DEFAULTS,
        sourceLine: 1,
      },
      {
        path: 'task.dataset.horizon',
        fileValue: '${horizon}',
        resolvedValue: moved ? '32' : '16',
        source: 'interpolation',
        origin: '${horizon}',
        sourceFile: DEFAULTS,
        sourceLine: 37,
      },
      {
        path: 'horizon',
        fileValue: '16',
        resolvedValue: moved ? '32' : '16',
        source: moved ? 'cli' : 'file',
        origin: moved ? '--horizon' : null,
        sourceFile: CONFIG,
        sourceLine: 5,
      },
      {
        path: 'bad._target_',
        fileValue: 'pkg.policy.NothingHere',
        resolvedValue: 'pkg.policy.NothingHere',
        source: 'file',
        origin: null,
        sourceFile: CONFIG,
        sourceLine: 6,
      },
    ],
    targets: [
      {
        path: 'bad._target_',
        target: 'pkg.policy.NothingHere',
        module: 'pkg.policy',
        symbol: 'NothingHere',
        file: null,
        line: null,
        reason: 'Kepler could not find NothingHere under /lab/diffusion_policy',
      },
    ],
    unresolved: [],
    deferred: [],
    defaults: [
      { key: '_self_', file: CONFIG, reason: null, contributed: 2 },
      { key: 'task: real_pusht_image', file: DEFAULTS, reason: null, contributed: 2 },
    ],
    files: [CONFIG, DEFAULTS],
  };
}

describe('the workbench', () => {
  let container: HTMLDivElement;
  let root: Root;
  let projectTree: ReturnType<typeof vi.fn>;
  let readProjectFile: ReturnType<typeof vi.fn>;
  let composeConfig: ReturnType<typeof vi.fn>;
  let openFolder: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    mocked.editors = 0;
    mocked.actions.length = 0;
    mocked.models.length = 0;
    projectTree = vi.fn(async () => TREE);
    readProjectFile = vi.fn(async ({ file }: { file: string }) => ({
      path: file,
      text: TEXT[file] ?? '',
      bytes: (TEXT[file] ?? '').length,
    }));
    composeConfig = vi.fn(async (request: { cli?: string[] }) => composed(request.cli ?? []));
    openFolder = vi.fn(async () => ROOT);
    (window as unknown as { kepler: unknown }).kepler = {
      projectTree,
      readProjectFile,
      composeConfig,
      openFolder,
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

  it('opens a real folder through the project channel, not a fixture', async () => {
    await act(async () => {
      root.render(<Workbench />);
      await Promise.resolve();
    });
    expect(container.querySelector('[data-workbench]')?.getAttribute('data-workbench')).toBe('empty');
    await act(async () => {
      await useWorkbench.getState().openProject(ROOT);
    });
    expect(projectTree).toHaveBeenCalledWith(ROOT);
    const files = [...container.querySelectorAll('[data-project-file]')];
    expect(files.map((file) => file.getAttribute('data-project-file'))).toEqual([
      `${ROOT}/config`,
      CONFIG,
      DEFAULTS,
    ]);
    expect(container.querySelector('[data-workbench]')?.getAttribute('data-project')).toBe(ROOT);
  });

  it('reads the config a person clicks and shows what its defaults entry wrote', async () => {
    await act(async () => {
      root.render(<Workbench />);
      await Promise.resolve();
    });
    await act(async () => {
      await useWorkbench.getState().openProject(ROOT);
    });
    const file = container.querySelector(`[data-project-file="${CONFIG}"]`) as HTMLElement;
    await act(async () => {
      file.click();
      await settle();
    });

    expect(readProjectFile).toHaveBeenCalledWith({ root: ROOT, file: CONFIG });
    expect(composeConfig).toHaveBeenCalledWith(expect.objectContaining({ file: CONFIG, roots: [ROOT] }));
    expect(container.querySelector('[data-editor]')?.getAttribute('data-editor')).toBe('open');
    expect(container.querySelector('[data-tab][aria-current="true"]')).not.toBeNull();

    const defaults = container.querySelector('[data-defaults]');
    expect(defaults?.textContent).toContain('task: real_pusht_image');
    expect(defaults?.textContent).toContain('real_pusht_image.yaml');

    // The row the spec names: a value the file on screen does not contain, with the line
    // written in the file the defaults entry brought in.
    const horizon = container.querySelector('[data-binding="task.dataset.horizon"]');
    expect(horizon?.textContent).toContain('${horizon} → 16');
    expect(horizon?.textContent).toContain('real_pusht_image.yaml:37');
    expect(horizon?.getAttribute('data-line')).toBe('37');

    const fromDefaults = container.querySelector('[data-binding="task.name"]');
    expect(fromDefaults?.getAttribute('data-source')).toBe('defaults');
    expect(fromDefaults?.textContent).toContain('real_pusht_image.yaml:1');

    const unresolved = container.querySelector('[data-binding="bad._target_"]');
    expect(unresolved?.getAttribute('data-source')).toBe('file');
    expect(unresolved?.getAttribute('data-target')).toBe('unresolved');
    expect(unresolved?.textContent).toContain('unresolved');
    expect(container.querySelector('[data-bindings]')?.getAttribute('data-bindings')).toBe('4');
  });

  it('opens the line a bindings row names, including a line in another file', async () => {
    await act(async () => {
      root.render(<Workbench />);
      await Promise.resolve();
    });
    await act(async () => {
      await useWorkbench.getState().openProject(ROOT);
      await settle();
    });
    await act(async () => {
      await useWorkbench.getState().openFile(CONFIG);
      await settle();
    });
    const row = container.querySelector('[data-binding="task.dataset.horizon"]') as HTMLElement;
    await act(async () => {
      row.click();
      await settle();
    });
    expect(readProjectFile).toHaveBeenCalledWith({ root: ROOT, file: DEFAULTS });
    expect(useWorkbench.getState().active).toBe(DEFAULTS);
    expect(useWorkbench.getState().reveal).toMatchObject({ file: DEFAULTS, line: 37 });
  });

  it('moves a value with the overrides line, and says which flag moved it', async () => {
    await act(async () => {
      root.render(<Workbench />);
      await Promise.resolve();
    });
    await act(async () => {
      await useWorkbench.getState().openProject(ROOT);
      await useWorkbench.getState().openFile(CONFIG);
      await settle();
    });
    const field = container.querySelector('[data-overrides]') as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(field, '--horizon 32');
      field.dispatchEvent(new Event('input', { bubbles: true }));
      await settle();
    });
    expect(useWorkbench.getState().overrides).toBe('--horizon 32');
    await act(async () => {
      await useWorkbench.getState().compose();
      await settle();
    });
    expect(composeConfig).toHaveBeenLastCalledWith(expect.objectContaining({ cli: ['--horizon', '32'] }));
    const moved = container.querySelector('[data-binding="horizon"]');
    expect(moved?.textContent).toContain('32');
    expect(moved?.getAttribute('data-source')).toBe('cli');
  });

  it('opens a folder from the empty state through the platform dialog', async () => {
    await act(async () => {
      root.render(<Workbench />);
      await Promise.resolve();
    });
    // The empty state is the shared component now, so its one action is `[data-empty-action]`; the
    // workbench's own `data-open-project` hook went with the block it named. What this test is about
    // is unchanged: that action opens a folder through the platform dialog.
    const open = container.querySelector('[data-open-project], [data-empty-action]') as HTMLElement;
    await act(async () => {
      open.click();
      await settle();
    });
    expect(openFolder).toHaveBeenCalled();
    expect(projectTree).toHaveBeenCalledWith(ROOT);
    expect(useWorkbench.getState().root).toBe(ROOT);
  });

  it('registers a save action and one editor for the workbench', async () => {
    await act(async () => {
      root.render(<Workbench />);
      await Promise.resolve();
    });
    await act(async () => {
      await useWorkbench.getState().openProject(ROOT);
      await useWorkbench.getState().openFile(CONFIG);
      await settle();
    });
    expect(mocked.editors).toBe(1);
    expect(mocked.actions).toContain('kepler.save');
  });
});
