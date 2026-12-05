/**
 * K31: compare a result with a finished run on the same starts (an import, a real-robot run, a
 * teammate's result) from Evaluate, without running anything new.
 */
// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ModelTestRecord } from '../src/main/model-test/kaggle-eval.ts';
import { ModelTestResult } from '../src/renderer/src/stations/compare/ModelTest.tsx';

const run = (id: string, modelId: string, benchmark = 'real:cubes'): ModelTestRecord =>
  ({
    id,
    request: { modelId, revision: null, benchmark, episodes: 40, seed: 1000, runner: 'local' },
    compareWith: null,
    state: 'done',
    folder: `/tmp/${id}`,
    startedAt: '2026-12-05T07:00:00Z',
    finishedAt: '2026-12-05T07:00:00Z',
    line: 'Real robot · 20 of 40',
    sentence: 'Scored by an operator.',
    verified: false,
    kaggle: null,
    revisions: ['real-robot'],
  }) as ModelTestRecord;

const score = (modelId: string, rate: number) => ({
  label: 'a',
  modelId,
  revision: 'real-robot',
  benchmark: 'real:cubes',
  successes: rate * 40,
  episodes: 40,
  rate,
  low: rate - 0.1,
  high: rate + 0.1,
  method: 'wilson',
  perTask: [],
  perEpisode: [],
  line: '',
  sentence: '',
});

afterEach(() => {
  delete (window as { kepler?: unknown }).kepler;
});

describe('compare with a finished run', () => {
  it('lists finished runs on the same benchmark and compares on the same starts', async () => {
    const compare = vi.fn(async () => ({
      ok: true,
      first: score('step 10000', 0.3),
      second: score('step 20000', 0.8),
      pairs: 40,
      aOnly: 1,
      bOnly: 21,
      ties: 18,
      deltaPoints: 50,
      lowPoints: 33,
      highPoints: 62,
      p: 0.0001,
      decided: true,
      side: 'ahead',
      stoppedEarly: null,
      line: 'step 20000 is better',
      sentence: 'step 20000 is better.',
    }));
    (window as { kepler?: unknown }).kepler = {
      modelTestScore: async () => ({ score: score('step 20000', 0.8), commands: [], faults: { checked: false, faults: [], line: '', sentence: '' }, withoutFaults: null }),
      modelTestCompare: compare,
    };
    const current = run('rt-2', 'step 20000');
    const others = [current, run('rt-1', 'step 10000'), run('rt-0', 'other bench', 'pusht'), { ...run('rt-3', 'running'), state: 'running' } as ModelTestRecord];
    const host = document.createElement('div');
    document.body.append(host);
    await act(async () => createRoot(host).render(<ModelTestResult run={current} others={others} onCompare={() => undefined} />));
    const picker = host.querySelector('[data-model-test-compare-pick]') as HTMLDetailsElement;
    await act(async () => {
      picker.open = true;
      picker.dispatchEvent(new Event('toggle'));
    });
    const choices = [...host.querySelectorAll('[data-model-test-against]')].map((one) => one.getAttribute('data-model-test-against'));
    expect(choices).toEqual(['rt-1']);
    await act(async () => (host.querySelector('[data-model-test-against="rt-1"]') as HTMLButtonElement).click());
    expect(compare).toHaveBeenCalledWith({ first: 'rt-1', second: 'rt-2' });
    expect(host.querySelector('[data-model-test-verdict]')?.textContent).toContain('step 20000 is better');
    expect(host.querySelector('[data-model-test-compare-pick] > summary')?.textContent).toBe('vs step 10000');
  });
});
