import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectTree } from '../src/shared/project.ts';

/**
 * The launch reader on the editor's own diagnostics surface: a launch file opened in a tab is
 * read through the bridge, and what the reader refuses is underlined where it was written.
 * Monaco is mocked so the markers themselves are the assertion.
 */
const mocked = vi.hoisted(() => ({
  markers: [] as { owner: string; lines: number[]; messages: string[]; severities: number[] }[],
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
    getPosition: () => ({ lineNumber: 1, column: 1 }),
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
        createModel: () => model,
        setModelMarkers: (
          _model: unknown,
          owner: string,
          markers: { startLineNumber: number; message: string; severity: number }[],
        ) => {
          mocked.markers.push({
            owner,
            lines: markers.map((marker) => marker.startLineNumber),
            messages: markers.map((marker) => marker.message),
            severities: markers.map((marker) => marker.severity),
          });
        },
      },
      Uri: { file: (value: string) => ({ path: value }) },
      KeyMod: { CtrlCmd: 1 },
      KeyCode: { KeyS: 1, F12: 2 },
      MarkerSeverity: { Error: 8, Warning: 4 },
    },
    languageOf: () => 'xml',
    EDITOR_FONT_SIZE: 12,
    EDITOR_FONT_FAMILY: 'monospace',
  };
});

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { Workbench } = await import('../src/renderer/src/stations/code/Workbench.tsx');
const { useWorkbench } = await import('../src/renderer/src/state/workbench.ts');
const { isLaunchFile, launchMarkers } = await import(
  '../src/renderer/src/stations/code/launch-diagnostics.ts'
);

const ROOT = '/lab/rover';
const LAUNCH = `${ROOT}/launch/bringup.launch.xml`;
const CONFIG = `${ROOT}/config/train.yaml`;

const TREE: ProjectTree = {
  root: ROOT,
  files: [
    { path: `${ROOT}/launch`, name: 'launch', kind: 'dir', depth: 0 },
    { path: LAUNCH, name: 'bringup.launch.xml', kind: 'file', depth: 1 },
    { path: CONFIG, name: 'train.yaml', kind: 'file', depth: 1 },
  ],
  truncated: false,
  skipped: [],
};

const READING = {
  file: LAUNCH,
  args: ['use_sim'],
  includes: [],
  diagnostics: [
    {
      line: 6,
      severity: 'error' as const,
      message: '$(find rover_driver) names a package that no package.xml under /lab/rover declares',
    },
    {
      line: 9,
      severity: 'warning' as const,
      message: '$(arg rate) has no default and no caller supplies it',
    },
  ],
};

describe('the launch diagnostics', () => {
  let container: HTMLDivElement;
  let root: Root;
  let launchRead: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    mocked.markers.length = 0;
    launchRead = vi.fn(async () => READING);
    (window as unknown as { kepler: unknown }).kepler = {
      projectTree: vi.fn(async () => TREE),
      readProjectFile: vi.fn(async ({ file }: { file: string }) => ({
        path: file,
        text: '<launch>\n  <include file="$(find rover_driver)/launch/base.launch"/>\n</launch>\n',
        bytes: 80,
      })),
      composeConfig: vi.fn(async () => ({
        file: CONFIG,
        entries: [],
        targets: [],
        unresolved: [],
        deferred: [],
        defaults: [],
        files: [],
      })),
      launchRead,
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

  it('reads a launch file and marks the lines the reader refuses', async () => {
    await act(async () => {
      root.render(<Workbench />);
      await Promise.resolve();
    });
    await act(async () => {
      await useWorkbench.getState().openProject(ROOT);
      await useWorkbench.getState().openFile(LAUNCH);
      await settle();
    });

    expect(launchRead).toHaveBeenCalledWith({ file: LAUNCH });
    const marker = mocked.markers.filter((entry) => entry.owner === 'kepler-launch').at(-1);
    expect(marker?.lines).toEqual([6, 9]);
    expect(marker?.severities).toEqual([8, 4]);
    expect(marker?.messages[0]).toContain('rover_driver');
    expect(marker?.messages[1]).toContain('no default');
  });

  it('leaves a file the reader does not understand unmarked', async () => {
    await act(async () => {
      root.render(<Workbench />);
      await Promise.resolve();
    });
    await act(async () => {
      await useWorkbench.getState().openProject(ROOT);
      await useWorkbench.getState().openFile(CONFIG);
      await settle();
    });

    expect(launchRead).not.toHaveBeenCalled();
    const marker = mocked.markers.filter((entry) => entry.owner === 'kepler-launch').at(-1);
    expect(marker?.lines).toEqual([]);
  });

  it('reads the fixture launch tree the probe uses, and marks what the reader refuses', async () => {
    const { readLaunch } = await import('../src/main/launch-file/index.ts');
    const reading = await readLaunch({
      file: 'fixtures/demo/launch/bringup.launch.xml',
      workspace: 'fixtures/demo',
    });

    expect(reading.diagnostics.map((entry) => [entry.line, entry.severity])).toEqual([
      [3, 'error'],
      [8, 'error'],
      [3, 'error'],
      [4, 'warning'],
    ]);
    const said = reading.diagnostics.map((entry) => entry.message).join(' ');
    for (const phrase of ['no package.xml', 'never_declared', 'declares no such argument', 'is not a file']) {
      expect(said).toContain(phrase);
    }
  });

  it('names the suffixes it reads and carries severity through', () => {
    expect(isLaunchFile(LAUNCH)).toBe(true);
    expect(isLaunchFile(`${ROOT}/launch/base.launch`)).toBe(true);
    expect(isLaunchFile(CONFIG)).toBe(false);
    const markers = launchMarkers(READING, { Error: 8, Warning: 4 });
    expect(markers.map((entry) => entry.startLineNumber)).toEqual([6, 9]);
    expect(markers.map((entry) => entry.severity)).toEqual([8, 4]);
  });
});
