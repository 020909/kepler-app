// @vitest-environment jsdom
/**
 * The rail below 1100 pixels: labels go, the controls stay, and a keyboard can still reach every
 * one of them.
 *
 * jsdom does not evaluate a media query, so the collapse itself is asserted against the stylesheet
 * that implements it, and the part that can be exercised — the order of the tab stops and the name
 * every control carries — is exercised in the DOM. A collapsed rail that loses a station's name is
 * a row of eight identical glyphs.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Rail } from '../src/renderer/src/components/Rail.tsx';
import { BREAKPOINTS, SHELL_METRICS } from '../src/renderer/src/design/metrics.ts';
import { focusablesIn } from '../src/renderer/src/design/focus.ts';
import { STATION_IDS } from '../src/renderer/src/design/shell.ts';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import { useWorkbench } from '../src/renderer/src/state/workbench.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const shellCss = readFileSync(resolve(process.cwd(), 'src/renderer/src/shell.css'), 'utf8');

describe('the rail', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    useWorkbench.setState({ root: null });
    useKeplerStore.setState({ dataset: { status: 'idle' }, fossils: { status: 'idle' }, station: 'loop' });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('collapses its labels at the width the contract names, and keeps the hit targets', () => {
    const block = shellCss.slice(shellCss.indexOf(`@media (max-width: ${BREAKPOINTS.railCollapse}px)`));
    expect(block).toContain(`--rail-width: ${SHELL_METRICS.railCollapsedWidth}px;`);
    expect(block).toContain('.rail-label,');
    expect(block).toMatch(/\.rail-label,[\s\S]*?display: none;/);
    // The collapsed target is 36 pixels wide, which is still a target and not a line of pixels.
    expect(block).toMatch(/width: 36px;/);
  });

  it('gives every control a name and a tooltip, so a collapsed glyph still says what it is', async () => {
    await act(async () => root.render(<Rail />));
    const stations = [...container.querySelectorAll('[data-station]')];
    expect(stations).toHaveLength(9);
    for (const station of stations) {
      expect(station.getAttribute('aria-label'), station.getAttribute('data-station') ?? '').toBeTruthy();
      expect(station.getAttribute('title'), station.getAttribute('data-station') ?? '').toBeTruthy();
    }
    for (const control of [container.querySelector('[data-rail-account]'), container.querySelector('[data-rail-settings]')]) {
      expect(control?.getAttribute('aria-label') ?? control?.textContent).toBeTruthy();
    }
  });

  it('puts every control in the tab order, in the order a person reads them', async () => {
    await act(async () => root.render(<Rail />));
    const nav = container.querySelector('nav.rail') as HTMLElement;
    const names = focusablesIn(nav).map(
      (element) =>
        element.getAttribute('data-station') ??
        (element.hasAttribute('data-rail-start-dismiss')
          ? 'start:dismiss'
          : element.hasAttribute('data-rail-start-item')
          ? `start:${element.getAttribute('data-rail-start-item') ?? ''}`
          : element.hasAttribute('data-rail-account')
              ? 'account'
            : element.hasAttribute('data-rail-home')
              ? 'home'
            : element.hasAttribute('data-rail-more-toggle')
              ? 'more'
            : element.hasAttribute('data-rail-settings')
              ? 'settings'
              : element.hasAttribute('data-sidebar-toggle')
                ? 'sidebar'
                : 'new'),
    );
    // The getting-started checklist (A3, after OpenHands) sits between the stations and the foot.
    // The ⌘B toggle sits in the head beside the brand, as in Cursor, so it is the first stop.
    expect(names).toEqual([
      // 7 Dec 2026: the mark and wordmark go Home from anywhere.
      'home',
      'sidebar',
      'new',
      'loop',
      'data',
      'train',
      'evaluate',
      'code',
      // More is a disclosure: closed, its four stations are inert and out of the tab order.
      'more',
      // K29: the checklist can be put away; its close is the first stop in it.
      'start:dismiss',
      // K31 (DX-D3): a real model test is the first step, one click from a fresh install.
      'start:example',
      'start:folder',
      'start:task',
      'start:dataset',
      'account',
      'settings',
    ]);
    // Every stop is the first stop of nothing: a traveller reaches each one without a mouse.
    expect(new Set(names).size).toBe(names.length);
  });

  it('keeps getting started as a one-line pill with its count until it is opened (7 Dec 2026)', async () => {
    useKeplerStore.setState({ dataset: { status: 'ready', index: { root: '/lab/pusht' } } as never, station: 'data' });
    await act(async () => root.render(<Rail />));
    const start = container.querySelector('[data-rail-start]') as HTMLDetailsElement;
    expect(start.getAttribute('data-rail-start-open')).toBe('no');
    expect(start.open).toBe(false);
    expect(start.querySelector('.rail-start-count')?.textContent?.trim()).toBe('2/4');
    // The list is still in the document behind the summary, so opening it restores the steps.
    expect(start.querySelectorAll('[data-rail-start-item]')).toHaveLength(4);
  });

  it('selects a station from the keyboard through the same button the mouse presses', async () => {
    await act(async () => root.render(<Rail />));
    const project = container.querySelector('[data-station="project"]') as HTMLButtonElement;
    project.focus();
    await act(async () => project.click());
    expect(useKeplerStore.getState().station).toBe('project');
    expect(project.getAttribute('aria-current')).toBe('true');
  });
});
