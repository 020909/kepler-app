/**
 * The drawer's bar, which is the part a person reads before typing anything.
 *
 * xterm is replaced with a stub here: a canvas is not what this test is about. What it holds is
 * the join — the bar names the iteration the session is attached to, the bridge is asked for a
 * session in the folder that is open, a window with no folder does not start a shell, and the
 * close button ends the session it opened.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TerminalSession } from '../src/shared/terminal.ts';

vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    cols = 80;
    rows = 24;
    loadAddon(): void {}
    open(): void {}
    onData(): { dispose(): void } {
      return { dispose: () => undefined };
    }
    write(): void {}
    focus(): void {}
    dispose(): void {}
  },
}));

vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class {
    fit(): void {}
  },
}));

const { TerminalDrawer } = await import('../src/renderer/src/components/TerminalDrawer.tsx');
const { useKeplerStore } = await import('../src/renderer/src/state/store.ts');
const { useWorkbench } = await import('../src/renderer/src/state/workbench.ts');

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SESSION: TerminalSession = {
  id: 'term-1',
  argv: ['/bin/zsh', '-l'],
  cwd: '/lab',
  iteration: '#412',
  state: 'running',
  startedAt: 1_700_000_000_000,
  endedAt: null,
  exitCode: null,
  output: '',
  commands: [],
  note: null,
};

interface Bridge {
  terminalOpen: ReturnType<typeof vi.fn>;
  terminalWrite: ReturnType<typeof vi.fn>;
  terminalCommand: ReturnType<typeof vi.fn>;
  terminalResize: ReturnType<typeof vi.fn>;
  terminalClose: ReturnType<typeof vi.fn>;
  onTerminalOutput: ReturnType<typeof vi.fn>;
}

function bridge(): Bridge {
  return {
    terminalOpen: vi.fn(async () => SESSION),
    terminalWrite: vi.fn(async () => undefined),
    terminalCommand: vi.fn(async () => SESSION),
    terminalResize: vi.fn(async () => undefined),
    terminalClose: vi.fn(async () => SESSION),
    onTerminalOutput: vi.fn(() => () => undefined),
  };
}

let container: HTMLDivElement;
let root: Root;

/** One turn for the drawer's deferred open, then the promise it awaits. */
async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  useKeplerStore.setState({ terminalOpen: true, iterationId: '#412' });
  useWorkbench.setState({ root: '/lab' });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  useKeplerStore.setState({ terminalOpen: false, iterationId: null });
  useWorkbench.setState({ root: null });
});

describe('the glue pane', () => {
  it('names the iteration before anything is typed, and opens a shell in the open folder', async () => {
    const kepler = bridge();
    (window as unknown as { kepler: unknown }).kepler = kepler;

    await act(async () => {
      root.render(<TerminalDrawer />);
    });
    await settle();

    expect(container.querySelector('[data-terminal-bar="term-1"]')).not.toBeNull();
    expect(container.querySelector('[data-terminal-iteration]')?.textContent).toContain('#412');
    expect(kepler.terminalOpen).toHaveBeenCalledTimes(1);
    expect(kepler.terminalOpen).toHaveBeenCalledWith({ root: '/lab', iteration: '#412', cols: 80, rows: 24 });
    expect(container.querySelector('[data-terminal-session]')?.textContent).toContain('/bin/zsh -l in /lab');
  });

  it('says the shell is unattached when no iteration is in view', async () => {
    useKeplerStore.setState({ iterationId: null });
    (window as unknown as { kepler: unknown }).kepler = bridge();

    await act(async () => {
      root.render(<TerminalDrawer />);
    });
    await settle();

    expect(container.querySelector('[data-terminal-iteration="none"]')?.textContent).toContain('no iteration in view');
  });

  it('does not start a shell in a window with no folder open', async () => {
    useWorkbench.setState({ root: null });
    const kepler = bridge();
    (window as unknown as { kepler: unknown }).kepler = kepler;

    await act(async () => {
      root.render(<TerminalDrawer />);
    });
    await settle();

    expect(kepler.terminalOpen).not.toHaveBeenCalled();
    expect(container.querySelector('[data-terminal-empty]')?.textContent).toContain('open a folder');
  });

  it('closes the session it opened when the close button is pressed', async () => {
    const kepler = bridge();
    (window as unknown as { kepler: unknown }).kepler = kepler;

    await act(async () => {
      root.render(<TerminalDrawer />);
    });
    await settle();

    const close = container.querySelector('[data-terminal-close]') as HTMLButtonElement;
    await act(async () => {
      close.click();
    });
    await settle();

    expect(useKeplerStore.getState().terminalOpen).toBe(false);
    expect(kepler.terminalClose).toHaveBeenCalledWith('term-1');
    expect(container.querySelector('[data-terminal-drawer]')).toBeNull();
  });

  it('renders nothing while the drawer is shut', async () => {
    useKeplerStore.setState({ terminalOpen: false });
    const kepler = bridge();
    (window as unknown as { kepler: unknown }).kepler = kepler;

    await act(async () => {
      root.render(<TerminalDrawer />);
    });

    expect(container.querySelector('[data-terminal-drawer]')).toBeNull();
    expect(kepler.terminalOpen).not.toHaveBeenCalled();
  });
});
