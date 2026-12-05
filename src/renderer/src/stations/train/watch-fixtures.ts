import type { WatchView } from '../../../../main/watch/checkpoints.ts';

/**
 * Capture fixture (`#watch=demo`): a watched run whose loss keeps falling while task success peaks
 * at step 20000 and falls at 30000. Numbers are made up for the screenshot; the app never shows this
 * unless the hash asks for it.
 */
export function watchFromHash(hash: string): readonly WatchView[] | null {
  if (!new URLSearchParams(hash.replace(/^#/, '')).has('watch')) return null;
  const row = (step: string, against: string | null, rate: number, verdict: 'baseline' | 'better' | 'same' | 'regression', line: string, loss: number) => ({
    step, against, verdict, line: `${line} · loss ${loss.toFixed(3)}`, sentence: line, testId: `fixture-${step}`, rate, low: Math.max(0, rate - 0.13), high: Math.min(1, rate + 0.13), loss,
  });
  const points = Array.from({ length: 160 }, (_, i) => ({ step: i * 250, value: 0.9 * Math.exp(-i / 45) + 0.06 + 0.01 * Math.sin(i / 3) }));
  return [
    {
      id: 'fixture', runDir: '/fixture/runs/diffusion-pusht', benchmark: 'pusht', name: 'diffusion-pusht (fixture)', host: null, pattern: 'checkpoints/{step}/pretrained_model', tested: [], waiting: null,
      training: { line: 'Loss fell, success fell · step 30000', sentence: 'fixture' },
      lossCurve: { tag: 'train/loss', points },
      diverged: '30000',
      rows: [
        row('10000', null, 0.46, 'baseline', 'Baseline · 23 of 50', 0.18),
        row('20000', '10000', 0.64, 'better', 'Better · +18 points vs 10000', 0.1),
        row('30000', '20000', 0.42, 'regression', 'Regression · −22 points vs 20000', 0.075),
      ],
    } as unknown as WatchView,
  ];
}
