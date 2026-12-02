// @vitest-environment jsdom
/**
 * Four presets, one selection, one confirmation and a per-project memory.
 *
 * The selection assertion is the one the step is about: rearranging the window must never be a
 * navigation, so `focus` survives every preset and the reset.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LayoutControls } from '../src/renderer/src/components/LayoutControls.tsx';
import { applyPreset, DEFAULT_LAYOUT, loadLayout, PRESET_IDS, resetLayout } from '../src/renderer/src/design/layout.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('the layout presets', () => {
  it('are four, and each rearranges the shared views without changing the object in view', () => {
    expect(PRESET_IDS).toHaveLength(4);
    const start = { ...DEFAULT_LAYOUT, focus: 'joint:shoulder_pan' };
    const arrangements = new Set<string>();
    for (const preset of PRESET_IDS) {
      const next = applyPreset(start, preset);
      expect(next.focus).toBe('joint:shoulder_pan');
      expect(next.preset).toBe(preset);
      arrangements.add(JSON.stringify(next.views));
    }
    // Four presets that produced the same arrangement would be four names for one layout.
    expect(arrangements.size).toBeGreaterThanOrEqual(3);
  });

  it('reset returns the default arrangement and keeps the selection', () => {
    const changed = { ...applyPreset(DEFAULT_LAYOUT, 'experiments'), tabs: ['Agent', 'Inspector'], inspectorWidth: 480, focus: 'run:42' };
    const reset = resetLayout(changed);
    expect(reset.tabs).toEqual(DEFAULT_LAYOUT.tabs);
    expect(reset.inspectorWidth).toBe(DEFAULT_LAYOUT.inspectorWidth);
    expect(reset.preset).toBe(DEFAULT_LAYOUT.preset);
    expect(reset.focus).toBe('run:42');
  });

  it('reads back only what it wrote, and refuses a corrupt entry rather than crashing', () => {
    const storage = new Map<string, string>();
    const fake = { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => void storage.set(key, value) };
    const state = { ...applyPreset(DEFAULT_LAYOUT, 'design'), inspectorWidth: 400 };
    fake.setItem('kepler:layout:lab', JSON.stringify(state));
    expect(loadLayout(fake, 'lab')?.inspectorWidth).toBe(400);
    expect(loadLayout(fake, 'other')).toBeNull();
    storage.set('kepler:layout:lab', '{not json');
    expect(loadLayout(fake, 'lab')).toBeNull();
  });
});

describe('the layout controls', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    globalThis.localStorage.clear();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    globalThis.localStorage.clear();
  });

  const press = async (selector: string): Promise<void> => {
    const element = container.querySelector(selector) as HTMLButtonElement;
    await act(async () => element.click());
  };

  it('applies a preset, persists the width and the tab order, and restores both on reopen', async () => {
    await act(async () => root.render(<LayoutControls project="lab" focus="joint:1" />));
    await press('[data-layout-preset="experiments"]');
    expect(container.querySelector('[data-layout-preset="experiments"]')?.getAttribute('aria-pressed')).toBe('true');

    const width = container.querySelector('[data-layout-inspector-width]') as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(width, '440');
      width.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(container.querySelector('[data-layout-inspector-value]')?.textContent).toBe('440 px');

    const firstTab = container.querySelector('[data-layout-tab="Inspector"] [data-layout-tab-right]') as HTMLButtonElement;
    await act(async () => firstTab.click());

    await act(async () => root.render(<div />));
    await act(async () => root.render(<LayoutControls project="lab" focus="joint:1" />));

    expect(container.querySelector('[data-layout-inspector-value]')?.textContent).toBe('440 px');
    expect(container.querySelector('[data-layout-preset="experiments"]')?.getAttribute('aria-pressed')).toBe('true');
    const order = [...container.querySelectorAll('[data-layout-tab]')].map((tab) => tab.getAttribute('data-layout-tab'));
    expect(order).toEqual(['Agent', 'Inspector']);
  });

  it('asks once before reset and changes nothing when the question is declined', async () => {
    await act(async () => root.render(<LayoutControls project="lab" focus={null} />));
    await press('[data-layout-preset="design"]');
    await press('[data-layout-reset]');
    expect(container.querySelector('[data-layout-confirm-line]')?.textContent).toContain('Reset to the default arrangement');
    await press('[data-layout-confirm-no]');
    expect(container.querySelector('[data-layout-confirm-line]')).toBeNull();
    expect(container.querySelector('[data-layout-preset="design"]')?.getAttribute('aria-pressed')).toBe('true');

    await press('[data-layout-reset]');
    await press('[data-layout-confirm-yes]');
    expect(container.querySelector('[data-layout-preset="code"]')?.getAttribute('aria-pressed')).toBe('true');
  });
});
