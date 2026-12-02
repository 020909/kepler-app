// @vitest-environment jsdom
/**
 * The Train station's fit surface: the seven rehearsal rows, the budget they were read in, and the
 * launch that follows them.
 *
 * The rehearsal is the gate, so the interesting assertions are the three states around it: a submit
 * with no rehearsal is refused in the surface's own words, a rehearsal that returns seven rows fills
 * seven rows and one budget line, and a submit after it reaches the channel exactly once with the
 * attempt id the surface minted. The bridge here is a stub and says nothing the product would say on
 * its own; every row it feeds back is the real `PreflightReport` shape.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FitPanel } from '../src/renderer/src/stations/train/FitPanel.tsx';
import { PREFLIGHT_LABELS, PREFLIGHT_ROWS, type PreflightReport } from '../src/shared/preflight.ts';
import type { AttemptRecord } from '../src/shared/attempt.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const REPORT: PreflightReport = {
  root: '/lab/takes',
  rows: PREFLIGHT_ROWS.map((id) => ({ id, state: 'pass' as const, sentence: `${PREFLIGHT_LABELS[id]} was found and matches the config` })),
  elapsedMs: 1200,
  budgetMs: 30_000,
  complete: true,
};

const RECORD: AttemptRecord = {
  id: 'fit-1',
  gpu: false,
  lines: 0,
  take: null,
  attachments: {} as never,
  note: null,
  uses: {} as never,
  recordedAt: '2026-12-02T05:00:00.000Z',
  endedAt: null,
  plan: { attemptId: 'fit-1', argv: ['python', 'train.py'], cwd: '/lab/takes', configFile: '/lab/takes/train_config.json' },
  state: 'running',
  startedAt: Date.now(),
  exitCode: null,
  refusal: null,
};

function installBridge(overrides: Record<string, unknown> = {}): { submitFit: ReturnType<typeof vi.fn>; preflight: ReturnType<typeof vi.fn> } {
  const preflight = vi.fn(async () => REPORT);
  const submitFit = vi.fn(async () => RECORD);
  (window as unknown as { kepler: Record<string, unknown> }).kepler = {
    preflight,
    submitFit,
    queue: async () => [],
    pollFit: async () => RECORD,
    ...overrides,
  };
  return { submitFit, preflight };
}

describe('the train station', () => {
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
    delete (window as unknown as { kepler?: unknown }).kepler;
  });

  const fill = async (fields: Record<string, string>): Promise<void> => {
    for (const [name, value] of Object.entries(fields)) {
      const input = container.querySelector(`input[name="${name}"]`) as HTMLInputElement;
      expect(input, name).not.toBeNull();
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      await act(async () => {
        setter?.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    }
  };

  it('refuses a submit with no rehearsal, and names what to press', async () => {
    installBridge();
    await act(async () => root.render(<FitPanel />));
    await fill({ takes: '/lab/takes', episodes: '40', epochs: '9', slug: 'owner/kernel' });

    const fit = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Fit');
    expect(fit, 'the form is complete').not.toBeUndefined();
    await act(async () => (fit as HTMLButtonElement).click());
    const confirm = [...container.querySelectorAll('button')].find((button) => button.textContent?.startsWith('Confirm submission'));
    expect(confirm).not.toBeUndefined();
    await act(async () => (confirm as HTMLButtonElement).click());
    expect(container.querySelector('[data-fit-sentence]')?.textContent).toContain('press Rehearse first');
  });

  it('rehearses into seven rows and one budget line', async () => {
    const { preflight } = installBridge();
    await act(async () => root.render(<FitPanel />));
    await fill({ takes: '/lab/takes', episodes: '40', epochs: '9', slug: 'owner/kernel' });

    await act(async () => (container.querySelector('[data-fit-rehearse]') as HTMLButtonElement).click());
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(preflight).toHaveBeenCalledTimes(1);
    const rows = [...container.querySelectorAll('[data-fit-row]')].map((row) => row.getAttribute('data-fit-row'));
    expect(rows).toEqual([...PREFLIGHT_ROWS]);
    expect(rows).toHaveLength(7);
    // The budget is printed beside the rows it was read in, not instead of them.
    const line = container.querySelector('[data-fit-preflight-line]')?.textContent ?? '';
    expect(line).toContain('7 rows');
    expect(line).toContain('7 pass');
    expect(line).toContain('1.2 s of 30 s');
    expect(container.querySelector('[data-fit-preflight]')?.getAttribute('data-fit-preflight')).toBe('complete');
  });

  it('launches after a passing rehearsal, once, with the attempt it minted', async () => {
    const { submitFit } = installBridge();
    await act(async () => root.render(<FitPanel />));
    await fill({ takes: '/lab/takes', episodes: '40', epochs: '9', slug: 'owner/kernel' });

    await act(async () => (container.querySelector('[data-fit-rehearse]') as HTMLButtonElement).click());
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => ([...container.querySelectorAll('button')].find((button) => button.textContent === 'Fit') as HTMLButtonElement).click());
    const confirm = [...container.querySelectorAll('button')].find((button) => button.textContent?.startsWith('Confirm submission'));
    await act(async () => (confirm as HTMLButtonElement).click());
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(submitFit).toHaveBeenCalledTimes(1);
    const request = submitFit.mock.calls[0]?.[0] as { attemptId: string; fit: { takes: string; episodes: number; epochs: number; slug: string } };
    expect(request.fit).toMatchObject({ takes: '/lab/takes', episodes: 40, epochs: 9, slug: 'owner/kernel' });
    // The attempt id exists before the row does, so a refusal still leaves something to look up.
    expect(request.attemptId.length).toBeGreaterThan(4);
    expect(container.querySelector('[data-fit-progress]'), 'the launch is on screen, not only in the log').not.toBeNull();
  });
});
