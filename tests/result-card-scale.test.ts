// @vitest-environment jsdom
/**
 * The result card's backing store and palettes (B9).
 *
 * A card is an image people post, so its size and colours are part of the contract: 2× the layout
 * size so it is sharp, and an explicit light or dark palette so a light-theme person does not share
 * a dark card (or the reverse). A fake context records what was painted, which is enough to check
 * both without a real canvas in the test environment.
 */
import { describe, expect, it } from 'vitest';
import { CARD_HEIGHT, CARD_PALETTES, CARD_SCALE, CARD_WIDTH, paintCard, type CardInput } from '../src/renderer/src/stations/compare/result-card.ts';

const INPUT: CardInput = {
  title: 'lerobot/diffusion_pusht',
  subtitle: 'PushT · this machine',
  arms: [{ modelId: 'lerobot/diffusion_pusht', rate: 0.54, low: 0.404, high: 0.67 }],
  verdict: '27 of 50 episodes',
  detail: 'Frames from this run’s own episodes',
  setup: 'Verified setup',
};

function fakeContext(): { context: CanvasRenderingContext2D; fills: string[]; scales: [number, number][] } {
  const fills: string[] = [];
  const scales: [number, number][] = [];
  let fillStyle = '';
  const context = {
    get fillStyle() {
      return fillStyle;
    },
    set fillStyle(value: string) {
      fillStyle = value;
      fills.push(value);
    },
    textBaseline: 'alphabetic',
    textAlign: 'left',
    font: '',
    globalAlpha: 1,
    lineWidth: 1,
    strokeStyle: '',
    fillRect: () => undefined,
    fillText: () => undefined,
    measureText: () => ({ width: 100 }),
    beginPath: () => undefined,
    roundRect: () => undefined,
    fill: () => undefined,
    arc: () => undefined,
    save: () => undefined,
    restore: () => undefined,
    clip: () => undefined,
    drawImage: () => undefined,
    stroke: () => undefined,
    scale: (x: number, y: number) => {
      scales.push([x, y]);
    },
  } as unknown as CanvasRenderingContext2D;
  return { context, fills, scales };
}

function paint(theme: 'dark' | 'light'): { width: number; height: number; fills: string[]; scales: [number, number][] } {
  const { context, fills, scales } = fakeContext();
  const canvas = { width: 0, height: 0, getContext: () => context };
  paintCard(canvas, INPUT, [], theme);
  return { width: canvas.width, height: canvas.height, fills, scales };
}

describe('the result card at 2× and in both themes', () => {
  it('paints a 2400 × 1350 backing store for a 1200 × 675 layout', () => {
    const painted = paint('dark');
    expect(CARD_SCALE).toBe(2);
    expect(painted.width).toBe(CARD_WIDTH * 2);
    expect(painted.height).toBe(CARD_HEIGHT * 2);
    expect(painted.scales).toEqual([[2, 2]]);
  });

  it('uses the dark palette for the dark theme and the light palette for the light one', () => {
    const dark = paint('dark');
    const light = paint('light');
    expect(dark.fills).toContain(CARD_PALETTES.dark.canvas);
    expect(light.fills).toContain(CARD_PALETTES.light.canvas);
    expect(dark.fills).not.toContain(CARD_PALETTES.light.ink);
    expect(light.fills).toContain(CARD_PALETTES.light.ink);
    expect(CARD_PALETTES.dark.ink).not.toBe(CARD_PALETTES.light.ink);
  });
});
