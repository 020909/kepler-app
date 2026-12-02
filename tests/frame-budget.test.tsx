// @vitest-environment jsdom
/**
 * The 30 fps resource mode and the frame budget it is held to.
 *
 * The mode is three things that have to agree: a setting that stores the choice, an attribute and a
 * stylesheet half that rounds every motion duration onto the 30 fps grid, and a paint gate that drops
 * a frame arriving inside the budget. Each is asserted here, because a mode that turns one of them on
 * and forgets another is a switch that changes a number and not the window.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { SETTINGS_GROUPS } from '../src/shared/settings.ts';
import {
  FULL_RATE,
  FRAME_CAP_KEY,
  POWER_RATE,
  currentFrameBudget,
  frameBudgetOf,
  frameBudgetReading,
  frameDue,
  setFrameBudget,
  useFrameBudget,
} from '../src/renderer/src/design/frame-budget.ts';
import { applyAppearance, appearanceVariables } from '../src/renderer/src/design/settings-rules.ts';
import { emitTokensCss } from '../src/renderer/src/design/emit.ts';
import { motion } from '../src/renderer/src/design/tokens.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement | null = null;

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  host?.remove();
  host = null;
  setFrameBudget(FULL_RATE);
});

function mount(node: () => JSX.Element): HTMLDivElement {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(node()));
  return host;
}

describe('the frame budget', () => {
  it('is 60 fps unless the resource mode is on, and 30 when it is', () => {
    expect(frameBudgetOf({})).toEqual(FULL_RATE);
    expect(frameBudgetOf({ [FRAME_CAP_KEY]: false })).toEqual(FULL_RATE);
    expect(frameBudgetOf({ [FRAME_CAP_KEY]: true })).toEqual({ fps: 30, frameMs: 1000 / 30 });
  });

  it('has a row in the settings inventory, so the mode is a setting and not a flag', () => {
    const rows = SETTINGS_GROUPS.flatMap((group) => group.rows);
    const row = rows.find((candidate) => candidate.key === FRAME_CAP_KEY);
    expect(row).toBeDefined();
    expect(row?.kind).toBe('boolean');
    expect(row?.defaultValue).toBe(false);
    expect(row?.scope).toBe('user');
  });

  it('prints the rate and the milliseconds a frame has', () => {
    expect(frameBudgetReading(FULL_RATE)).toBe('60 fps · 16.7 ms a frame');
    expect(frameBudgetReading(POWER_RATE)).toBe('30 fps · 33.3 ms a frame');
  });

  it('drops a frame that arrives inside the budget and draws the next one', () => {
    // A 60 Hz compositor stamping at 16.62 ms is inside a 60 fps budget only because of the half
    // millisecond; without it every other frame would be dropped and the window would halve.
    expect(frameDue(16.62, 0, FULL_RATE)).toBe(true);
    expect(frameDue(8.3, 0, FULL_RATE)).toBe(false);
    // The same stamps against 30 fps: one in two is drawn, which is the mode doing its job.
    expect(frameDue(16.62, 0, POWER_RATE)).toBe(false);
    expect(frameDue(33.3, 0, POWER_RATE)).toBe(true);
    // And the tolerance cannot let a 30 fps window paint at 60.
    expect(frameDue(16.7 + 8.3, 16.7, POWER_RATE)).toBe(false);
  });

  it('writes the attribute and the variables the stylesheet reads onto the document', () => {
    const target = document.createElement('div');
    applyAppearance(target, { [FRAME_CAP_KEY]: true, 'appearance.density': 'compact', 'appearance.fontSize': 16 });
    expect(target.getAttribute('data-frame-cap')).toBe('30');
    expect(target.style.getPropertyValue('--row-height')).toBe('30px');
    expect(target.style.getPropertyValue('--type-body')).toBe('16px');
    applyAppearance(target, { [FRAME_CAP_KEY]: false });
    expect(target.getAttribute('data-frame-cap')).toBe('60');
  });

  it('emits a stylesheet that rounds every motion duration onto the 30 fps grid', () => {
    const css = emitTokensCss();
    const block = css.slice(css.indexOf(":root[data-frame-cap='30']"));
    const at = (name: string): number => {
      const match = new RegExp(`--motion-${name}: ([0-9.]+)ms;`).exec(block);
      expect(match, `--motion-${name} is in the 30 fps block`).not.toBeNull();
      return Number(match?.[1]);
    };
    const frameMs = 1000 / 30;
    for (const [name, token] of Object.entries(motion)) {
      if (token.duration === 0) continue;
      const emitted = at(name);
      // A whole number of frames, and never shorter than the duration the full rate uses.
      expect(emitted % 33.3).toBeLessThan(33.4);
      expect(emitted).toBeGreaterThanOrEqual(token.duration);
      expect(emitted).toBeLessThan(token.duration + frameMs);
    }
    expect(block).toContain('--frame-ms: 33.3ms');
    // The full rate keeps the registry's own durations, so the mode is a mode and not a rewrite.
    expect(css).toContain("  --motion-hover: 120ms;");
  });

  it('is one value for the window, so a reader and a painter cannot disagree', async () => {
    const seen: string[] = [];
    function Reader(): JSX.Element {
      seen.push(frameBudgetReading(useFrameBudget()));
      return <span>{frameBudgetReading(useFrameBudget())}</span>;
    }
    const rendered = mount(() => <Reader />);
    expect(rendered.textContent).toBe('60 fps · 16.7 ms a frame');
    await act(async () => setFrameBudget(POWER_RATE));
    expect(currentFrameBudget().fps).toBe(30);
    expect(rendered.textContent).toBe('30 fps · 33.3 ms a frame');
    expect(seen).toContain('60 fps · 16.7 ms a frame');
  });
});
