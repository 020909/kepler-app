/**
 * The hypothesis rows in the inspector.
 *
 * The panel computes no verdict: it renders the line `kepler test` would print, and the tests
 * hold that promise — the row's text is the line the channel returned, and a verdict is a word
 * on the row rather than something the surface decided for itself.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HypothesisFolder } from '../src/main/hypothesis/index.ts';

const { HypothesesPanel } = await import('../src/renderer/src/components/HypothesesPanel.tsx');
const { useWorkbench } = await import('../src/renderer/src/state/workbench.ts');

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function folder(testing: HypothesisFolder['tested'], refusals: string[] = []): HypothesisFolder {
  return { files: testing.map((entry) => entry.hypothesis), refusals, tested: testing, corpus: 'sha256:abc' };
}

function tested(): HypothesisFolder['tested'] {
  return [
    {
      hypothesis: {
        id: 'H-14',
        claim: 'episodes under 45% coverage fail more often',
        scope: '/lab/hypotheses/takes',
        condition: { field: 'coverage', op: '<', value: 0.45 },
        discriminator: 'success',
        direction: 'lower',
        threshold: 0.2,
        evidence: null,
        file: '/lab/hypotheses/H-14.yaml',
      },
      result: {
        verdict: 'supported',
        fresh: 'supported',
        reason: 'coverage < 0.45 predicts less success: the subsets differ by 58 points and the intervals do not overlap',
        subset: { successes: 3, trials: 12, rate: null },
        complement: { successes: 10, trials: 12, rate: null },
        difference: -0.58,
      },
      line: 'H-14 · episodes under 45% coverage fail more often · supported 3/12 v 10/12 · [9,53] · never tested',
    },
    {
      hypothesis: {
        id: 'H-15',
        claim: 'the lamp being off predicts failure',
        scope: '/lab/hypotheses/takes',
        condition: { field: 'lamp', op: '==', value: 'off' },
        discriminator: 'success',
        direction: 'higher',
        threshold: 0.2,
        evidence: null,
        file: '/lab/hypotheses/H-15.yaml',
      },
      result: {
        verdict: 'undecidable',
        fresh: 'undecidable',
        reason: 'the corpus measures no `lamp`, so `the lamp being off predicts failure` cannot be decided on it',
        subset: { successes: 0, trials: 0, rate: null },
        complement: { successes: 0, trials: 0, rate: null },
        difference: null,
      },
      line: 'H-15 · the lamp being off predicts failure · undecidable 0/0 v 0/0 · no interval · never tested',
    },
  ];
}

let container: HTMLDivElement;
let root: Root;

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  window.location.hash = '#hypotheses=%2Flab%2Fhypotheses';
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  window.location.hash = '';
  useWorkbench.setState({ root: null });
  (window as unknown as { kepler: unknown }).kepler = undefined;
});

describe('the hypothesis rows', () => {
  it('renders one row per file, carrying the line the channel returned', async () => {
    const hypotheses = vi.fn(async () => folder(tested()));
    (window as unknown as { kepler: unknown }).kepler = { hypotheses };

    await act(async () => {
      root.render(<HypothesesPanel />);
    });
    await settle();

    expect(hypotheses).toHaveBeenCalledWith('/lab/hypotheses');
    const rows = [...container.querySelectorAll('[data-hypothesis]')];
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toBe(
      'H-14 · episodes under 45% coverage fail more often · supported 3/12 v 10/12 · [9,53] · never tested',
    );
    expect(container.querySelector('[data-hypothesis-verdict]')?.getAttribute('data-hypothesis-verdict')).toBe('supported');
    expect(container.querySelectorAll('[data-hypothesis-verdict="undecidable"]')).toHaveLength(1);
  });

  it('opens the sentence behind a verdict, and closes it again', async () => {
    (window as unknown as { kepler: unknown }).kepler = { hypotheses: vi.fn(async () => folder(tested())) };
    await act(async () => {
      root.render(<HypothesesPanel />);
    });
    await settle();

    expect(container.querySelector('[data-hypothesis-card]')).toBeNull();
    const row = container.querySelector('[data-hypothesis="H-15"] button') as HTMLButtonElement;
    await act(async () => {
      row.click();
    });
    expect(container.querySelector('[data-hypothesis-card="H-15"]')?.textContent).toContain('the corpus measures no `lamp`');
    await act(async () => {
      row.click();
    });
    expect(container.querySelector('[data-hypothesis-card]')).toBeNull();
  });

  it('says the folder holds no hypothesis rather than going blank', async () => {
    (window as unknown as { kepler: unknown }).kepler = { hypotheses: vi.fn(async () => folder([])) };
    await act(async () => {
      root.render(<HypothesesPanel />);
    });
    await settle();
    expect(container.querySelector('[data-hypotheses-empty]')?.textContent).toBe('no hypothesis files in this folder');
  });

  it('prints a refusal by name, not as an empty list', async () => {
    (window as unknown as { kepler: unknown }).kepler = {
      hypotheses: vi.fn(async () => folder([], ['broken.yaml: the file holds no fields'])),
    };
    await act(async () => {
      root.render(<HypothesesPanel />);
    });
    await settle();
    expect(container.querySelector('[data-hypotheses-refusal]')?.textContent).toBe('broken.yaml: the file holds no fields');
  });

  it('says a build with no channel cannot test a belief rather than showing none', async () => {
    (window as unknown as { kepler: unknown }).kepler = {};
    await act(async () => {
      root.render(<HypothesesPanel />);
    });
    await settle();
    expect(container.querySelector('[data-hypotheses-refusal]')?.textContent).toBe('this build exposes no hypothesis channel');
  });

  it('reads the open project folder when no capture names one', async () => {
    window.location.hash = '';
    useWorkbench.setState({ root: '/lab/project' });
    const hypotheses = vi.fn(async () => folder([]));
    (window as unknown as { kepler: unknown }).kepler = { hypotheses };

    await act(async () => {
      root.render(<HypothesesPanel />);
    });
    await settle();

    expect(hypotheses).toHaveBeenCalledWith('/lab/project/hypotheses');
  });

  it('renders nothing at all when there is no folder to read', async () => {
    window.location.hash = '';
    useWorkbench.setState({ root: null });
    await act(async () => {
      root.render(<HypothesesPanel />);
    });
    expect(container.innerHTML).toBe('');
  });
});
