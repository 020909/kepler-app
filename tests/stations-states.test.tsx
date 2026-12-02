// @vitest-environment jsdom
/**
 * Every state a surface can be in, exercised as a component.
 *
 * The rule the product makes about states is small and absolute: an empty surface offers one
 * action, a loading surface says what it is doing, a cancelled surface says nothing is running, and
 * an error names a code and a next step. Each of those is a component with a test here, and the
 * station matrix at the bottom proves all eight surfaces can be reached with nothing open at all.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmptyState } from '../src/renderer/src/components/EmptyState.tsx';
import { ErrorState } from '../src/renderer/src/components/ErrorState.tsx';
import { LoadingState } from '../src/renderer/src/components/LoadingState.tsx';
import { Onboarding } from '../src/renderer/src/components/Onboarding.tsx';
import { StationSurface } from '../src/renderer/src/components/StationSurface.tsx';
import { STATION_IDS } from '../src/renderer/src/design/shell.ts';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import { useWorkbench } from '../src/renderer/src/state/workbench.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('the states', () => {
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

  it('gives an empty surface a title, one line and exactly one action', async () => {
    const onAction = vi.fn();
    await act(async () => root.render(<EmptyState title="No project" line="Open a folder to see what it can run." actionLabel="Open a folder" onAction={onAction} />));
    expect(container.querySelector('.empty-title')?.textContent).toBe('No project');
    expect(container.querySelectorAll('[data-empty-action]')).toHaveLength(1);
    await act(async () => (container.querySelector('[data-empty-action]') as HTMLButtonElement).click());
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('gives an error a code, a sentence and a next step', async () => {
    await act(async () => root.render(<ErrorState code="SIM_BINARY_MISSING" sentence="The MuJoCo binary is not where this project expects it." actionLabel="Choose a binary" onAction={() => undefined} />));
    expect(container.querySelector('[data-error-state="SIM_BINARY_MISSING"]')).not.toBeNull();
    expect(container.querySelector('.error-sentence')?.textContent).toContain('not where this project expects it');
    expect(container.querySelector('[data-error-action]')).not.toBeNull();
  });

  it('says what it is loading and how far it has got, and cancels only when it can', async () => {
    const onCancel = vi.fn();
    await act(async () => root.render(<LoadingState title="Reading the dataset" line="Counting episodes in two files." done={2} total={8} onCancel={onCancel} />));
    expect(container.querySelector('[data-loading-state]')?.getAttribute('data-loading-state')).toBe('partial');
    expect(container.querySelector('[data-loading-progress]')?.textContent).toContain('2 of 8');
    await act(async () => (container.querySelector('[data-loading-cancel]') as HTMLButtonElement).click());
    expect(onCancel).toHaveBeenCalledTimes(1);

    await act(async () => root.render(<LoadingState title="Reading the dataset" line="Counting episodes." />));
    expect(container.querySelector('[data-loading-cancel]')).toBeNull();
    expect(container.querySelector('[data-loading-state]')?.getAttribute('data-loading-state')).toBe('loading');
  });

  it('reads a cancelled surface as a decision, not as a failure', async () => {
    await act(async () => root.render(<LoadingState title="Fitting" line="Three of nine epochs finished." cancelled onCancel={() => undefined} />));
    const state = container.querySelector('[data-loading-state]');
    expect(state?.getAttribute('data-loading-state')).toBe('cancelled');
    expect(state?.textContent).toContain('Nothing is running now');
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(container.querySelector('[data-loading-cancel]')).toBeNull();
  });
});

describe('first launch', () => {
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

  it('takes three steps and never blocks the product on the model', async () => {
    const onOpenFolder = vi.fn();
    const onDone = vi.fn();
    await act(async () =>
      root.render(
        <Onboarding
          capabilities={[{ label: 'Robot', state: 'measured', sentence: 'One arm, six joints, read from so101.urdf.', source: 'so101.urdf' }, { label: 'Dataset', state: 'unknown', sentence: 'No dataset is in this folder.', source: 'datasets/' }]}
          modelStatus="absent"
          onOpenFolder={onOpenFolder}
          onOpenSample={() => undefined}
          onConnectModel={() => undefined}
          onDone={onDone}
        />,
      ),
    );
    expect(container.querySelector('[data-onboarding-step="1"]')).not.toBeNull();
    expect(container.querySelector('[data-onboarding-open]')).not.toBeNull();
    expect(container.querySelector('[data-onboarding-sample]')).not.toBeNull();

    await act(async () => (container.querySelector('[data-onboarding-open]') as HTMLButtonElement).click());
    expect(onOpenFolder).toHaveBeenCalledTimes(1);

    // Step two: the report, with the unknown counted and its file named.
    expect(container.querySelector('[data-onboarding-step]')?.getAttribute('data-onboarding-step')).toBe('2');
    expect(container.querySelectorAll('[data-capability]')).toHaveLength(2);
    expect(container.querySelector('[data-capability-state="unknown"]')?.textContent).toContain('No dataset is in this folder');
    expect(container.querySelector('[data-onboarding-unknowns]')?.textContent).toContain('1 of 2');

    // Step three: optional, skippable, and skipping finishes the launch.
    await act(async () => (container.querySelector('[data-onboarding-continue]') as HTMLButtonElement).click());
    expect(container.querySelector('[data-onboarding-step]')?.getAttribute('data-onboarding-step')).toBe('3');
    await act(async () => (container.querySelector('[data-onboarding-skip]') as HTMLButtonElement).click());
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('is honest about an empty folder', async () => {
    await act(async () => root.render(<Onboarding capabilities={[]} modelStatus="absent" onOpenFolder={() => undefined} onOpenSample={() => undefined} onDone={() => undefined} />));
    await act(async () => (container.querySelector('[data-onboarding-sample]') as HTMLButtonElement).click());
    expect(container.querySelector('[data-onboarding-empty]')?.textContent).toContain('no robot, no dataset and no run');
    // No capability rows are invented to fill the space.
    expect(container.querySelectorAll('[data-capability]')).toHaveLength(0);
  });
});

/**
 * The stations whose bodies this lane owns. The other four (code, replay, evaluate, loop) show a
 * sentence with no way out when nothing is open; adopting the shared empty state there is an edit
 * in their own lane's files and is reported rather than made here.
 */
const OWNED: ReadonlySet<string> = new Set(['project', 'record', 'train', 'visualise']);

describe('the eight surfaces with nothing open', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    useWorkbench.setState({ root: null });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    useWorkbench.setState({ root: null });
  });

  it('renders each station with no project, no robot, no dataset and no key', async () => {
    expect(STATION_IDS).toHaveLength(8);
    for (const station of STATION_IDS) {
      useKeplerStore.setState({ station, dataset: { status: 'idle' }, fossils: { status: 'idle' }, selection: null } as never);
      await act(async () => root.render(<StationSurface />));
      await act(async () => {
        await Promise.resolve();
      });
      const heading = container.querySelector('h1');
      expect(heading, station).not.toBeNull();
      expect((heading?.textContent ?? '').length, station).toBeGreaterThan(2);
      // Something to read or something to press: a station may not be a blank plane.
      const words = (container.textContent ?? '').trim().length;
      expect(words, station).toBeGreaterThan(20);
      if (OWNED.has(station)) {
        expect(container.querySelectorAll('button, a[href], input, select, textarea').length, station).toBeGreaterThan(0);
      }
    }
  });
});

describe('a dataset that could not be read', () => {
  it('names the reason and says nothing on disk changed', async () => {
    useWorkbench.setState({ root: '/lab/broken' });
    useKeplerStore.setState({
      station: 'visualise',
      fossils: { status: 'idle' },
      selection: null,
      dataset: { status: 'error', label: 'episodes.jsonl', reason: 'line 12 is not JSON' },
    } as never);
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => root.render(<StationSurface />));
    expect(container.textContent).toContain('Could not read');
    expect(container.textContent).toContain('line 12 is not JSON');
    expect(container.textContent).toContain('Nothing was changed on disk');
    await act(async () => root.unmount());
    container.remove();
    useWorkbench.setState({ root: null });
  });
});

describe('docs/states.md', () => {
  const doc = readFileSync(resolve(process.cwd(), 'docs/states.md'), 'utf8');
  const rows = doc.split('\n').filter((line) => line.startsWith('| ') && !line.startsWith('| Surface') && !line.startsWith('| ---'));

  it('gives every row a test, and every test it names exists', () => {
    expect(rows.length).toBeGreaterThan(20);
    for (const row of rows) {
      const match = /`(tests\/[a-z0-9-]+\.test\.tsx?)`/.exec(row);
      expect(match, row).not.toBeNull();
      if (match !== null) expect(existsSync(resolve(process.cwd(), match[1] ?? '')), match[1]).toBe(true);
    }
  });
});
