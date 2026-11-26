import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComposedConfig } from '../src/shared/config.ts';
import type { ProjectTree } from '../src/shared/project.ts';

/**
 * The symbol half of the workbench, driven from the panel a person clicks: the definition
 * a `_target_` row opens, the marker under a target that resolves to nothing, and a rename
 * that goes through the main process and reports what it wrote.
 *
 * Monaco is mocked; the bridge is a set of spies. The assertions are about the channels a
 * click reaches, which is what a fixture cannot fake.
 */
const mocked = vi.hoisted(() => ({
  markers: [] as { owner: string; lines: number[]; messages: string[] }[],
  models: [] as string[],
}));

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
    addAction: () => ({ dispose: () => undefined }),
    setModel: () => undefined,
    getModel: () => model,
    getPosition: () => ({ lineNumber: 3, column: 1 }),
    dispose: () => undefined,
    revealLineInCenterIfOutsideViewport: () => undefined,
    setPosition: () => undefined,
    focus: () => undefined,
    layout: () => undefined,
  };
  return {
    monaco: {
      editor: {
        create: () => editor,
        createModel: (text: string) => {
          mocked.models.push(text);
          return model;
        },
        setModelMarkers: (_model: unknown, owner: string, markers: { startLineNumber: number; message: string }[]) => {
          mocked.markers.push({
            owner,
            lines: markers.map((marker) => marker.startLineNumber),
            messages: markers.map((marker) => marker.message),
          });
        },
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

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { Workbench } = await import('../src/renderer/src/stations/code/Workbench.tsx');
const { useWorkbench } = await import('../src/renderer/src/state/workbench.ts');

const ROOT = '/lab/dp';
const CONFIG = `${ROOT}/config/train.yaml`;
const POLICY = `${ROOT}/pkg/policy.py`;

const TREE: ProjectTree = {
  root: ROOT,
  files: [
    { path: `${ROOT}/config`, name: 'config', kind: 'dir', depth: 0 },
    { path: CONFIG, name: 'train.yaml', kind: 'file', depth: 1 },
    { path: POLICY, name: 'policy.py', kind: 'file', depth: 1 },
  ],
  truncated: false,
  skipped: [],
};

function composed(): ComposedConfig {
  return {
    file: CONFIG,
    entries: [
      {
        path: 'policy._target_',
        fileValue: 'pkg.policy.PushtPolicy',
        resolvedValue: 'pkg.policy.PushtPolicy',
        source: 'file',
        origin: null,
        sourceFile: CONFIG,
        sourceLine: 3,
      },
      {
        path: 'bad._target_',
        fileValue: 'pkg.policy.NothingHere',
        resolvedValue: 'pkg.policy.NothingHere',
        source: 'file',
        origin: null,
        sourceFile: CONFIG,
        sourceLine: 7,
      },
      {
        path: 'horizon',
        fileValue: '16',
        resolvedValue: '16',
        source: 'file',
        origin: null,
        sourceFile: CONFIG,
        sourceLine: 9,
      },
    ],
    targets: [
      {
        path: 'policy._target_',
        target: 'pkg.policy.PushtPolicy',
        module: 'pkg.policy',
        symbol: 'PushtPolicy',
        file: POLICY,
        line: 4,
        reason: null,
      },
      {
        path: 'bad._target_',
        target: 'pkg.policy.NothingHere',
        module: 'pkg.policy',
        symbol: 'NothingHere',
        file: null,
        line: null,
        reason: 'Kepler could not find NothingHere under /lab/dp',
      },
    ],
    unresolved: [],
    deferred: [],
    defaults: [],
    files: [CONFIG],
  };
}

describe('the workbench symbols', () => {
  let container: HTMLDivElement;
  let root: Root;
  let readProjectFile: ReturnType<typeof vi.fn>;
  let renameSymbol: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    mocked.markers.length = 0;
    mocked.models.length = 0;
    readProjectFile = vi.fn(async ({ file }: { file: string }) => ({
      path: file,
      text: 'class PushtPolicy:\n    pass\n',
      bytes: 30,
    }));
    renameSymbol = vi.fn(async () => ({
      from: 'PushtPolicy',
      to: 'PushtPolicyTwo',
      files: [
        { file: POLICY, lines: [1] },
        { file: CONFIG, lines: [3] },
      ],
      skipped: [],
    }));
    (window as unknown as { kepler: unknown }).kepler = {
      projectTree: vi.fn(async () => TREE),
      readProjectFile,
      composeConfig: vi.fn(async () => composed()),
      renameSymbol,
      symbolReferences: vi.fn(async () => ({
        symbol: 'PushtPolicy',
        definition: { file: POLICY, line: 1 },
        references: [
          { file: POLICY, line: 1, text: 'class PushtPolicy:', kind: 'definition' },
          { file: CONFIG, line: 3, text: '  _target_: pkg.policy.PushtPolicy', kind: 'config' },
        ],
      })),
      openFolder: vi.fn(async () => ROOT),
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
      root.render(<Workbench />);
      await Promise.resolve();
    });
    await act(async () => {
      await useWorkbench.getState().openProject(ROOT);
      await useWorkbench.getState().openFile(CONFIG);
      await settle();
    });
  };

  it('underlines a _target_ that resolves to no file, at the line that writes it', async () => {
    await open();
    const diagnostic = mocked.markers.filter((entry) => entry.owner === 'kepler-targets').at(-1);
    expect(diagnostic?.lines).toEqual([7]);
    expect(diagnostic?.messages[0]).toContain('NothingHere');
  });

  it('opens the module file at the symbol when a row asks for the definition', async () => {
    await open();
    const definition = container.querySelector('[data-definition="policy._target_"]') as HTMLElement;
    expect(definition).not.toBeNull();
    await act(async () => {
      definition.click();
      await settle();
    });
    expect(readProjectFile).toHaveBeenCalledWith({ root: ROOT, file: POLICY });
    expect(useWorkbench.getState().active).toBe(POLICY);
    expect(useWorkbench.getState().reveal).toMatchObject({ file: POLICY, line: 4 });
  });

  it('renames across the configs through the bridge and reports what it wrote', async () => {
    await open();
    const rename = container.querySelector('[data-rename="policy._target_"]') as HTMLElement;
    await act(async () => {
      rename.click();
      await settle();
    });
    // Before the name is typed: what the rename will touch. The read has existed in the main
    // process since 1.10 and nothing called it, so this is the assertion that keeps it alive.
    expect(
      container.querySelector('[data-rename-reference-count]')?.textContent,
    ).toBe('2 references in 2 files \u00b7 press one to open it');
    expect(container.querySelectorAll('[data-rename-reference]')).toHaveLength(2);
    const field = container.querySelector('[data-rename-input]') as HTMLInputElement;
    expect(field.value).toBe('PushtPolicy');
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(field, 'PushtPolicyTwo');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const submit = container.querySelector('[data-rename-submit]') as HTMLElement;
    await act(async () => {
      submit.click();
      await settle();
    });
    expect(renameSymbol).toHaveBeenCalledWith({
      root: ROOT,
      symbol: 'PushtPolicy',
      to: 'PushtPolicyTwo',
      definition: POLICY,
    });
    expect(container.querySelector('[data-rename-report]')?.textContent).toContain(
      'renamed PushtPolicy → PushtPolicyTwo in 2 files',
    );
    expect(container.querySelector('[data-rename-bar]')).toBeNull();
  });

  it('keeps a refusal on screen rather than closing the rename', async () => {
    renameSymbol.mockRejectedValueOnce(new Error("Error invoking remote method 'kepler:symbol:rename': ProjectRefusal: nothing in this folder names `NothingHere`"));
    await open();
    await act(async () => {
      (container.querySelector('[data-rename="bad._target_"]') as HTMLElement).click();
      await settle();
    });
    const field = container.querySelector('[data-rename-input]') as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(field, 'Something');
      field.dispatchEvent(new Event('input', { bubbles: true }));
      (container.querySelector('[data-rename-submit]') as HTMLElement).click();
      await settle();
    });
    expect(container.querySelector('[data-rename-bar]')).not.toBeNull();
    expect(container.querySelector('[data-rename-error]')?.textContent).toContain(
      'nothing in this folder names',
    );
  });
});
