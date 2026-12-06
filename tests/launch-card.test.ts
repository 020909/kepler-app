/** Launch: the image to post carries exactly the numbers Evaluate shows. */
import { describe, expect, it } from 'vitest';
import { cardFrameOrder, cardLines, signedPoints } from '../src/renderer/src/stations/compare/result-card';

describe('the result image (launch)', () => {
  it('says the rate, its interval and whether the setup is verified', () => {
    const lines = cardLines({ title: 'lerobot/diffusion_pusht', subtitle: 'PushT · Kaggle T4', arms: [{ modelId: 'lerobot/diffusion_pusht', rate: 0.54, low: 0.404, high: 0.67 }], verdict: '27 of 50 episodes', detail: "Frames from this run's own episodes", setup: 'Verified setup' });
    expect(lines).toContain('lerobot/diffusion_pusht 54% (40%–67%)');
    expect(lines).toContain('27 of 50 episodes');
    expect(lines.at(-1)).toBe('Verified setup');
  });

  it('carries both models and the paired verdict for a comparison', () => {
    const lines = cardLines({ title: 'a vs b', subtitle: 'PushT', arms: [{ modelId: 'a', rate: 0.6, low: 0.46, high: 0.72 }, { modelId: 'b', rate: 0.52, low: 0.39, high: 0.65 }], verdict: 'No clear difference yet', detail: '−8 points · paired 95% -27 to 11 · p 0.54', setup: 'Unverified setup' });
    expect(lines.filter((line) => /%/.test(line) && /\(/.test(line))).toHaveLength(2);
    expect(lines).toContain('No clear difference yet');
  });

  it('writes signed points with a real minus sign', () => {
    expect(signedPoints(-27.4)).toBe('−27');
    expect(signedPoints(11)).toBe('+11');
    expect(signedPoints(0.2)).toBe('0');
  });

  it('shows up to three failures first, then passes, six frames at most', () => {
    const frames = Array.from({ length: 12 }, (_, i) => ({ url: `v${i}.mp4`, passed: i >= 8 }));
    const order = cardFrameOrder(frames);
    expect(order).toHaveLength(6);
    expect(order.slice(0, 3).every((frame) => !frame.passed)).toBe(true);
    expect(order.slice(3).every((frame) => frame.passed)).toBe(true);
    const fewPasses = cardFrameOrder(Array.from({ length: 8 }, (_, i) => ({ url: `v${i}.mp4`, passed: i === 0 })));
    expect(fewPasses.filter((frame) => frame.passed)).toHaveLength(1);
    expect(fewPasses).toHaveLength(6);
  });
});
