/** Launch, moment 3: loss and success on one chart, the divergence and the best checkpoint marked. */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { thin } from '../src/main/watch/checkpoints.ts';
import { WatchList, stepLabel, watchChartModel } from '../src/renderer/src/stations/train/WatchRun.tsx';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const row = (step: string, rate: number, verdict: string) => ({ step, against: null, verdict, line: '', sentence: '', testId: `t${step}`, rate, low: rate - 0.1, high: rate + 0.1 }) as never;
const view = {
  id: 'w1', runDir: '/runs/exp', benchmark: 'pusht', name: 'exp', waiting: null, tested: [], training: { line: 'Loss fell, success fell · step 30000', sentence: '' },
  rows: [row('10000', 0.5, 'baseline'), row('20000', 0.62, 'better'), row('30000', 0.41, 'regression')],
  lossCurve: { tag: 'train/loss', points: [{ step: 0, value: 1 }, { step: 15000, value: 0.4 }, { step: 30000, value: 0.1 }] },
  diverged: '30000',
} as never;

describe('the loss and success chart (launch)', () => {
  it('marks the best checkpoint and the one where loss fell while success fell', () => {
    const model = watchChartModel(view)!;
    expect(model.best).toBe('20000');
    expect(model.diverged).toBe('30000');
    expect(model.loss.map((point) => point.y)).toEqual([1, (0.4 - 0.1) / 0.9, 0]);
  });

  it('draws it, with the two marks in the key', () => {
    const host = document.createElement('div');
    const root = createRoot(host);
    act(() => root.render(<WatchList views={[view]} onRemove={() => undefined} />));
    expect(host.querySelector('[data-watch-chart="3"]')).not.toBeNull();
    expect(host.querySelector('[data-watch-point="30000"]')?.getAttribute('data-state')).toBe('diverged');
    expect(host.querySelector('[data-watch-point="20000"]')?.getAttribute('data-state')).toBe('best');
    expect(host.textContent).toContain('keep step 20000');
    act(() => root.unmount());
  });

  it('labels steps short on the axis', () => {
    expect(stepLabel(400)).toBe('400');
    expect(stepLabel(2000)).toBe('2k');
    expect(stepLabel(12500)).toBe('12.5k');
    expect(stepLabel(1_200_000)).toBe('1.2M');
  });

  it("shows a checkpoint's numbers on hover and labels the two marks on the chart", () => {
    const host = document.createElement('div');
    const root = createRoot(host);
    act(() => root.render(<WatchList views={[view]} onRemove={() => undefined} />));
    expect(host.querySelector('[data-watch-point="20000"] .watch-chart-tag')?.textContent).toBe('keep 20k');
    expect(host.querySelector('[data-watch-point="30000"] .watch-chart-tag')?.textContent).toBe('loss ↓ success ↓');
    const hit = host.querySelector('[data-watch-point="30000"] .watch-chart-hit')!;
    act(() => hit.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })));
    expect(host.querySelector('[data-watch-tip="30000"]')?.textContent).toContain('41% success');
    act(() => root.unmount());
  });

  it('thins a long loss log to 200 points and keeps the last', () => {
    const points = Array.from({ length: 5000 }, (_, step) => step);
    const kept = thin(points);
    expect(kept).toHaveLength(200);
    expect(kept.at(-1)).toBe(4999);
  });
});
