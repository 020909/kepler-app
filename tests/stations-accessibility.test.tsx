// @vitest-environment jsdom
/**
 * The accessibility rules a test can hold without a browser.
 *
 * Contrast is arithmetic and lives in `tests/contrast.test.ts`. What is left is the DOM: every
 * icon-only control named, the two live regions a person waiting on work needs, the reduced-motion
 * rule present with its exemptions, and the copy obeying the two rules the design document states.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Rail } from '../src/renderer/src/components/Rail.tsx';
import { ContextBar } from '../src/renderer/src/components/ContextBar.tsx';
import { BottomDock } from '../src/renderer/src/components/BottomDock.tsx';
import { StatusBar } from '../src/renderer/src/components/StatusBar.tsx';
import { RightDock } from '../src/renderer/src/components/RightDock.tsx';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import { useWorkbench } from '../src/renderer/src/state/workbench.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8');

/** Every button with no text of its own needs a name, and that is the whole rule. */
function unnamedButtons(container: HTMLElement): string[] {
  return [...container.querySelectorAll('button')]
    .filter((button) => (button.textContent ?? '').trim() === '')
    .filter((button) => (button.getAttribute('aria-label') ?? '') === '')
    .map((button) => button.outerHTML.slice(0, 80));
}

describe('the shell is usable without seeing it', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    useWorkbench.setState({ root: '/lab/kepler-arm' });
    useKeplerStore.setState({ station: 'code', dataset: { status: 'idle' }, fossils: { status: 'idle' }, selection: null } as never);
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    useWorkbench.setState({ root: null });
  });

  it('gives every icon-only control an accessible name', async () => {
    for (const element of [<Rail />, <ContextBar />, <BottomDock />, <StatusBar />, <RightDock tabs={['Inspector', 'Agent']} inspector={<p>i</p>} agent={<p>a</p>} />]) {
      await act(async () => root.render(element));
      expect(unnamedButtons(container)).toEqual([]);
    }
  });

  it('announces job status and offers a second live region for work in progress', async () => {
    (window as unknown as { kepler?: unknown }).kepler = { attempts: async () => [{}, {}] };
    await act(async () => root.render(<StatusBar />));
    await act(async () => {
      await Promise.resolve();
    });
    expect(container.querySelector('[data-status-jobs]')?.getAttribute('aria-live')).toBe('polite');
    // The loading surface's own region, which is the second one a person waiting on work needs.
    const loading = read('src/renderer/src/components/LoadingState.tsx');
    expect(loading).toContain('aria-live="polite"');
    delete (window as unknown as { kepler?: unknown }).kepler;
  });

  it('drops spatial motion when the system asks, and keeps status feedback', () => {
    const shell = read('src/renderer/src/shell.css');
    const block = shell.slice(shell.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(block).toContain('transition-duration: 0ms');
    expect(block).toContain('animation-duration: 0ms');
    expect(block).toContain('animation-iteration-count: 1');
    // The pip, the selected row and the simulation label are feedback, not motion.
    expect(block).toContain('.rail-pip');
    expect(block).toContain('.context-sim');
  });
});

describe('the copy', () => {
  const FILES = [
    'src/renderer/src/components/EmptyState.tsx',
    'src/renderer/src/components/ErrorState.tsx',
    'src/renderer/src/components/LoadingState.tsx',
    'src/renderer/src/components/Onboarding.tsx',
    'src/renderer/src/stations/project/ProjectSurface.tsx',
    'src/renderer/src/stations/project/ImportWizard.tsx',
    'src/renderer/src/components/CommandPalette.tsx',
  ];

  it('never shouts, never asks please, and never says a thing is coming soon', () => {
    for (const file of FILES) {
      const text = read(file);
      expect(text, file).not.toMatch(/coming soon/i);
      expect(text, file).not.toMatch(/\bPlease\b/);
      expect(text, file).not.toMatch(/HELD-OUT/);
      expect(text, file).not.toMatch(/sir|obviously|simply/i);
    }
  });

  it('keeps every state sentence in docs/states.md short enough to read in one glance', () => {
    const doc = read('docs/states.md');
    const rows = doc.split('\n').filter((line) => line.startsWith('| ') && !line.startsWith('| Surface') && !line.startsWith('| ---'));
    expect(rows.length).toBeGreaterThan(10);
    for (const row of rows) {
      const cell = (row.split('|')[3] ?? '').trim();
      expect(cell.length, cell).toBeGreaterThan(3);
      expect(cell.length, cell).toBeLessThan(200);
    }
  });
});

describe('toasts', () => {
  it('does not raise a toast for a row that is already on screen', () => {
    const OWNED = [
      'src/renderer/src/components',
      'src/renderer/src/stations/project',
      'src/renderer/src/stations/episode',
      'src/renderer/src/stations/train',
      'src/renderer/src/stations/record',
      'src/renderer/src/stations/actions',
      'src/renderer/src/stations/adopt',
    ];
    const offenders: string[] = [];
    const walk = (path: string): void => {
      const full = resolve(process.cwd(), path);
      const { readdirSync, statSync } = require('node:fs') as typeof import('node:fs');
      for (const entry of readdirSync(full)) {
        const child = `${path}/${entry}`;
        if (statSync(resolve(process.cwd(), child)).isDirectory()) walk(child);
        else if (/\.(tsx?|css)$/.test(entry)) {
          const text = read(child);
          // The rule is about raising a toast for something already on screen, not about a toast
          // primitive existing: the kit added `Toast` in `components/kit/surfaces.tsx` for K21.9, and
          // a definition is not a call. A call site still fails this.
          if (/(?<!function\s)\b(toast|notify|snackbar)\s*\(/i.test(text)) offenders.push(child);
        }
      }
    };
    for (const path of OWNED) walk(path);
    expect(offenders).toEqual([]);
  });
});
