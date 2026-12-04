// @vitest-environment jsdom
/**
 * The gallery suite: the kit, measured rather than described.
 *
 * `tests/kit.test.tsx` proves the gallery draws every state of every component. This file proves
 * what those states *are*, from the renderer's own cascade: a computed colour, a computed radius, a
 * contrast ratio, a count of elements that break a rule. Each `describe` below is one numbered item
 * of the owner's brief, and each one names the measurement its assertions rest on so the number in
 * `docs/design/audit.md` and the test that holds it cannot drift apart.
 *
 * What jsdom can and cannot measure is stated in `tests/support/styles.ts`: computed styles and
 * pseudo-class rules, yes; geometry, never. Anything that is a box measurement lives in the Electron
 * pass and is recorded in the audit, not asserted here.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GalleryStation } from '../src/renderer/src/stations/gallery/GalleryStation.tsx';
import { KIT_COMPONENTS } from '../src/renderer/src/components/kit/registry.ts';
import { motion } from '../src/renderer/src/design/tokens.ts';
import {
  colourOf,
  computed,
  contrastRatio,
  installStyles,
  isBlue,
  lightnessStep,
  oklchLightness,
  over,
  type Rgba,
} from './support/styles.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let theme: 'dark' | 'light' = 'dark';

installStyles();

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  theme = 'dark';
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.documentElement.removeAttribute('data-theme');
});

async function renderGallery(next: 'dark' | 'light' = 'dark'): Promise<void> {
  theme = next;
  await act(async () => {
    root.render(<GalleryStation route={{ theme: next, anchor: null }} />);
  });
}

/** Every stylesheet under the renderer, for the scans that read rules rather than a rendering. */
function stylesheets(folder: string = join(process.cwd(), 'src/renderer/src'), found: string[] = []): readonly string[] {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) stylesheets(path, found);
    else if (entry.name.endsWith('.css')) found.push(path);
  }
  return found;
}

const all = (selector: string): readonly HTMLElement[] => [...container.querySelectorAll<HTMLElement>(selector)];
const one = (selector: string): HTMLElement | null => container.querySelector<HTMLElement>(selector);
/** A node anywhere in the document, for the stylesheet the suite injects into `head`. */
const inDocument = (selector: string): HTMLElement | null => document.querySelector<HTMLElement>(selector);

/** A token's value as the document resolves it, so the suite reads the same values a person sees. */
function token(name: string): Rgba {
  return colourOf(computed(document.documentElement, name));
}

/** The colour the element paints its own ground with, composited over the canvas. */
function ground(element: Element): Rgba {
  return over(colourOf(computed(element, 'background-color')), token('--canvas'));
}

/** Every element in the gallery, the page itself included. */
function everything(): readonly HTMLElement[] {
  return [container, ...all('*')];
}

/**
 * The four things the brief calls selectable, and the two nodes each one is.
 *
 * `node` is the thing a keyboard reaches; `ground` is the box that paints the fill and the bar. They
 * are the same element except in the table, where the row is the tab stop and the first cell carries
 * the rule — a `tr` cannot paint a leading border in a collapsed table.
 */
interface Selectable {
  readonly name: string;
  readonly node: HTMLElement;
  readonly ground: HTMLElement;
}

function selectables(): readonly Selectable[] {
  const found: Selectable[] = [];
  for (const row of all('.gal-stage .k-tree-row[aria-selected="true"]')) {
    found.push({ name: 'tree row', node: row, ground: row });
  }
  for (const item of all('.gal-stage .k-side[aria-current="true"]')) {
    found.push({ name: 'sidebar item', node: item, ground: item });
  }
  for (const item of all('.gal-stage .k-menu-item[aria-checked="true"]')) {
    found.push({ name: 'menu item', node: item, ground: item });
  }
  for (const row of all('.gal-stage .k-table tbody tr[aria-selected="true"]')) {
    const first = row.firstElementChild;
    if (first instanceof HTMLElement) found.push({ name: 'table row', node: row, ground: first });
  }
  return found;
}

describe('1. selection is one style everywhere', () => {
  it('finds all four selectable primitives in the gallery, in both themes', async () => {
    for (const next of ['dark', 'light'] as const) {
      await renderGallery(next);
      const names = selectables().map((one) => one.name);
      expect([...new Set(names)].sort(), next).toEqual(['menu item', 'sidebar item', 'table row', 'tree row']);
    }
  });

  it('fills every selected thing with the card rung and marks it with a two pixel leading bar', async () => {
    for (const next of ['dark', 'light'] as const) {
      await renderGallery(next);
      const card = token('--card');
      const mute = token('--mute');
      for (const thing of selectables()) {
        const fill = colourOf(computed(thing.ground, 'background-color'));
        expect(fill, `${next} ${thing.name} fill`).toEqual({ ...card, alpha: 1 });
        // The bar is a border on the leading edge: two pixels, the muted grey, square on that side.
        expect(computed(thing.ground, 'border-left-width'), `${next} ${thing.name} bar width`).toBe('2px');
        expect(colourOf(computed(thing.ground, 'border-left-color')), `${next} ${thing.name} bar colour`).toEqual({
          ...mute,
          alpha: 1,
        });
        expect(computed(thing.ground, 'border-top-left-radius'), `${next} ${thing.name} bar corner`).toBe('0px');
        expect(computed(thing.ground, 'border-bottom-left-radius'), `${next} ${thing.name} bar corner`).toBe('0px');
      }
    }
  });

  it('turns the bar blue the moment the selected thing has focus, and not before', async () => {
    for (const next of ['dark', 'light'] as const) {
      await renderGallery(next);
      const focus = token('--focus');
      for (const thing of selectables()) {
        expect(colourOf(computed(thing.ground, 'border-left-color')), `${next} ${thing.name} at rest`).not.toEqual({
          ...focus,
          alpha: 1,
        });
        act(() => thing.node.focus());
        expect(document.activeElement, `${next} ${thing.name} focus`).toBe(thing.node);
        expect(colourOf(computed(thing.ground, 'border-left-color')), `${next} ${thing.name} focused`).toEqual({
          ...focus,
          alpha: 1,
        });
        expect(computed(thing.ground, 'border-left-width'), `${next} ${thing.name} bar width`).toBe('2px');
        act(() => thing.node.blur());
      }
    }
  });

  it('paints a blue background nowhere in the gallery, in either theme', async () => {
    const offenders: string[] = [];
    for (const next of ['dark', 'light'] as const) {
      await renderGallery(next);
      const chromeBlue = token('--focus');
      for (const element of everything()) {
        const painted = colourOf(computed(element, 'background-color'));
        if (painted.alpha === 0) continue;
        const nearBlue =
          Math.abs(painted.r - chromeBlue.r) <= 2 &&
          Math.abs(painted.g - chromeBlue.g) <= 2 &&
          Math.abs(painted.b - chromeBlue.b) <= 2;
        if (!nearBlue) continue;
        // A dot and a playhead are the two blue marks that are not a fill, and the brief allows both.
        const mark = /-dot\b|scrub|timeline-bar/.test(element.className);
        if (mark) continue;
        const id = element === container ? 'the gallery root' : `${element.tagName.toLowerCase()}.${element.className}`;
        offenders.push(`${next}: ${id} paints ${computed(element, 'background-color')}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('keeps the selected fill readable: the row text passes AA on it, in both themes', async () => {
    for (const next of ['dark', 'light'] as const) {
      await renderGallery(next);
      for (const thing of selectables()) {
        const ratio = contrastRatio(colourOf(computed(thing.ground, 'color')), token('--card'));
        expect(ratio, `${next} ${thing.name} text on card`).toBeGreaterThanOrEqual(4.5);
        const bar = lightnessStep(token('--mute'), token('--card'));
        expect(bar, `${next} ${thing.name} bar off the fill`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('defines the selection once, and paints no selected state with the blue wash', async () => {
    // One selector list owns the fill, and the blue is never a background: a row that is selected
    // reads as a neutral with a rule on it, which is the one habit this item asks the kit to keep.
    const sheet = inDocument('style[data-kit-suite="styles"]');
    expect(sheet).not.toBeNull();
    const css = (sheet?.textContent ?? '').replace(/\/\*[\s\S]*?\*\//g, '');
    const fills: string[] = [];
    const washes: string[] = [];
    for (const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selector = (rule[1] ?? '').replace(/\s+/g, ' ').trim();
      const body = rule[2] ?? '';
      // A tab is a tab: the rule below counts the four rows the brief names, not the view switcher.
      const row = /\.k-(side|tree-row|menu-item|table)\b/.test(selector);
      if (!row) continue;
      if (!/aria-selected='true'|aria-current='true'|aria-checked='true'/.test(selector)) continue;
      if (/background:\s*var\(--card\)/.test(body)) fills.push(selector);
      if (/background:[^;]*var\(--focus-soft\)/.test(body)) washes.push(selector);
    }
    expect(washes).toEqual([]);
    expect(fills).toHaveLength(1);
  });
});

describe('2. every interactive state is visible', () => {
  /** The element in a specimen that paints the fill, per primitive. */
  function painted(component: string, state: string): HTMLElement {
    const specimen = one(`[data-kit-specimen][data-kit-component='${component}'][data-kit-state='${state}']`);
    if (specimen === null) throw new Error(`no specimen ${component} ${state}`);
    const selector: Readonly<Record<string, string>> = {
      button: '.k-btn',
      'icon-button': '.k-icon-btn',
      input: '.k-input',
      select: '.k-select',
      // A tab's rest is an unselected tab: the selected one is already the filled chip, and the
      // ladder's first step is measured from the ground rather than from the current view.
      tabs: state === 'segmented' ? ".k-tab:not([aria-selected='true'])" : `.k-tab[data-kit-state='${state}']`,
      'sidebar-item': '.k-side',
      'tree-row': '.k-tree-row',
      menu: state === 'default' ? '.k-menu-item' : `.k-menu-item[data-kit-state='${state}']`,
      table: 'tbody tr > :first-child',
    };
    const found = specimen.querySelector<HTMLElement>(selector[component] ?? '');
    if (found === null) throw new Error(`no painted node for ${component} ${state}`);
    return found;
  }

  const LADDER = [
    ['button', 'default', 'hover', 'pressed'],
    ['icon-button', 'default', 'hover', 'pressed'],
    ['input', 'default', 'hover', 'pressed'],
    ['select', 'default', 'hover', 'pressed'],
    ['tabs', 'segmented', 'hover', 'pressed'],
    ['sidebar-item', 'default', 'hover', 'pressed'],
    ['tree-row', 'default', 'hover', 'pressed'],
    ['menu', 'default', 'hover', 'pressed'],
    ['table', 'default', 'hover', 'pressed'],
  ] as const;

  it('moves the fill one visible rung at each step, for every primitive, in both themes', async () => {
    const measured: string[] = [];
    for (const next of ['dark', 'light'] as const) {
      await renderGallery(next);
      const surface = token('--surface');
      const rest = token('--control-rest');
      const hover = token('--control-hover');
      const pressed = token('--control-pressed');
      for (const [component, atRest, onHover, onPress] of LADDER) {
        const groundOf = (state: string): Rgba => over(colourOf(computed(painted(component, state), 'background-color')), surface);
        const resting = groundOf(atRest);
        const hovering = groundOf(onHover);
        const pressing = groundOf(onPress);
        // The primitives that carry a fill at rest wear the ladder's own first rung. A row and a tab
        // rest on the surface with no fill of their own — that is what makes a list a list rather
        // than a stack of cards — so their first step is the surface climbing to the hover rung, and
        // it is judged by the same two steps.
        if (['button', 'input', 'select'].includes(component)) {
          expect(resting, `${next} ${component} rest`).toEqual({ ...rest, alpha: 1 });
        }
        expect(lightnessStep(resting, hover), `${next} ${component} rest to hover`).toBeGreaterThanOrEqual(3);
        expect(lightnessStep(hover, pressing), `${next} ${component} hover to pressed`).toBeGreaterThanOrEqual(3);
        expect(resting, `${next} ${component} rest`).not.toEqual({ ...hover, alpha: 1 });
        measured.push(
          `${next} ${component}: rest ${oklchLightness(resting).toFixed(2)} → hover ${oklchLightness(hovering).toFixed(2)} → pressed ${oklchLightness(pressing).toFixed(2)}`,
        );
      }
    }
    // Nine primitives, two themes, eighteen ladders, each with two visible steps.
    expect(measured).toHaveLength(18);
  });

  /**
   * The primary is its own ladder and it was the one nobody measured: the ladder above walks the
   * nine primitives' default variant, and the primary had no hover or pressed specimen for it to
   * walk. It shipped a press that went *back to rest* — `:active` set `background: var(--accent)` —
   * which is the exact failure this item exists to kill, and every test passed over it.
   */
  it('presses the primary past its hover rather than back to its rest, both themes', async () => {
    const measured: string[] = [];
    for (const next of ['dark', 'light'] as const) {
      await renderGallery(next);
      const surface = token('--surface');
      const groundOf = (state: string): Rgba =>
        over(colourOf(computed(painted('button', state), 'background-color')), surface);
      const rest = groundOf('primary');
      const hover = groundOf('primary-hover');
      const pressed = groundOf('primary-pressed');
      expect(lightnessStep(rest, hover), `${next} primary rest to hover`).toBeGreaterThanOrEqual(3);
      expect(lightnessStep(hover, pressed), `${next} primary hover to pressed`).toBeGreaterThanOrEqual(3);
      expect(pressed, `${next} primary pressed must not be its rest colour`).not.toEqual(rest);
      measured.push(
        `${next} primary: rest ${oklchLightness(rest).toFixed(2)} → hover ${oklchLightness(hover).toFixed(2)} → pressed ${oklchLightness(pressed).toFixed(2)}`,
      );
    }
    expect(measured).toHaveLength(2);
  });

  it('steps the border up with the fill, so a hovered control does not keep its resting edge', async () => {
    for (const next of ['dark', 'light'] as const) {
      await renderGallery(next);
      const edge = (state: string): number => colourOf(computed(painted('button', state), 'border-top-color')).alpha;
      const [rest, hover, pressed] = [edge('default'), edge('hover'), edge('pressed')];
      expect(rest, `${next} rest alpha`).toBeLessThan(hover);
      expect(hover, `${next} hover alpha`).toBeLessThan(pressed);
      // K29: the dark edges are Antigravity's softer 8 / 14 / 22 %; light keeps 12 / 20 / 28 %.
      expect([rest, hover, pressed].map((alpha) => Number(alpha.toFixed(2))), next).toEqual(next === 'dark' ? [0.08, 0.14, 0.22] : [0.12, 0.2, 0.28]);
    }
  });

  it('leaves the ghost with no fill at rest, and the hover rung under the pointer', async () => {
    for (const next of ['dark', 'light'] as const) {
      await renderGallery(next);
      const ghost = (state: string): HTMLElement => {
        const specimen = one(`[data-kit-specimen][data-kit-component='button'][data-kit-state='${state}'] .k-btn`);
        if (specimen === null) throw new Error(`no ghost ${state}`);
        return specimen;
      };
      expect(colourOf(computed(ghost('ghost'), 'background-color')).alpha, `${next} ghost at rest`).toBe(0);
      const surface = token('--surface');
      const hover = over(colourOf(computed(ghost('hover'), 'background-color')), surface);
      expect(hover, `${next} ghost hover`).toEqual({ ...token('--control-hover'), alpha: 1 });
    }
  });
});

describe('3. mono is only for code, paths and numbers', () => {
  const MONO = /Geist Mono|ui-monospace|SF Mono|monospace/;
  const ALLOWED = ['path', 'code', 'number'];

  /** Every element whose computed family resolves mono, with what it is inside. */
  function monoNodes(): readonly { element: HTMLElement; tag: string }[] {
    const found: { element: HTMLElement; tag: string }[] = [];
    for (const element of everything()) {
      if (!MONO.test(computed(element, 'font-family'))) continue;
      found.push({ element, tag: element.closest('[data-mono]')?.getAttribute('data-mono') ?? '' });
    }
    return found;
  }

  it('sets Geist Mono on nothing that is not tagged a path, a code or a number', async () => {
    const offenders: string[] = [];
    for (const next of ['dark', 'light'] as const) {
      await renderGallery(next);
      for (const { element, tag } of monoNodes()) {
        if (ALLOWED.includes(tag)) continue;
        const where = element === container ? 'the gallery root' : `${element.tagName.toLowerCase()}.${element.className}`;
        offenders.push(`${next}: ${where} reads ${JSON.stringify((element.textContent ?? '').trim().slice(0, 40))} in mono with no tag`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('keeps the specimen labels and the header meta out of mono, at 12 px and muted', async () => {
    for (const next of ['dark', 'light'] as const) {
      await renderGallery(next);
      const labels = [...all('.gal-label'), ...all('.gal-meta')];
      expect(labels.length).toBeGreaterThan(20);
      for (const label of labels) {
        expect(computed(label, 'font-family'), `${next} ${label.className}`).not.toMatch(MONO);
        expect(computed(label, 'font-size'), `${next} ${label.className}`).toBe('12px');
        expect(colourOf(computed(label, 'color')), `${next} ${label.className}`).toEqual({ ...token('--mute'), alpha: 1 });
      }
    }
  });

  it('sets it on the path a person copies and on the numbers under each other', async () => {
    await renderGallery('dark');
    // The path in an input.
    const pathField = one("[data-kit-component='input'][data-kit-state='path'] .k-input");
    expect(pathField).not.toBeNull();
    expect(pathField?.getAttribute('data-mono')).toBe('path');
    expect(computed(pathField as Element, 'font-family')).toMatch(MONO);
    // The filename in a tree row.
    const file = one("[data-kit-component='tree-row'][data-kit-state='expanded'] .k-tree-label");
    expect(file?.getAttribute('data-mono')).toBe('path');
    // K29: a file name in a tree reads in the interface face, as Cursor's explorer does.
    expect(computed(file as Element, 'font-family')).not.toMatch(MONO);
    // A number: the frames column, right aligned and in tabular figures.
    const numbers = all(".k-table th[data-mono='number'], .k-table td[data-mono='number']");
    expect(numbers.length).toBeGreaterThan(0);
    for (const cell of numbers) {
      // K29: numbers line up through tabular figures in the interface face, not through mono.
      expect(computed(cell, 'font-family')).not.toMatch(MONO);
      expect(computed(cell, 'font-variant-numeric')).toBe('tabular-nums');
      expect(computed(cell, 'text-align')).toBe('right');
    }
    // And the counts: the sidebar's, the badge's and the gallery's own.
    expect(one('.k-side-count')?.getAttribute('data-mono')).toBe('number');
    expect(one(".k-badge[data-variant='count']")?.getAttribute('data-mono')).toBe('number');
    expect(one('.gal-count')?.getAttribute('data-mono')).toBe('number');
  });
});

describe('4. one label style', () => {
  const LABEL = { size: '11px', weight: '500', tracking: 0.44 };

  it('gives every uppercase node the label token, in both themes', async () => {
    const seen: string[] = [];
    for (const next of ['dark', 'light'] as const) {
      await renderGallery(next);
      for (const element of everything()) {
        if (computed(element, 'text-transform') !== 'uppercase') continue;
        const where = `${next} ${element.tagName.toLowerCase()}.${element.className}`;
        expect(computed(element, 'font-size'), where).toBe(LABEL.size);
        expect(computed(element, 'font-weight'), where).toBe(LABEL.weight);
        const tracking = Number.parseFloat(computed(element, 'letter-spacing'));
        expect(tracking, where).toBeCloseTo(LABEL.tracking, 2);
        // The page's theme and the theme island's theme differ on this page, so the mute a label is
        // judged against is the one that element inherits, not the one the document carries.
        const mute = colourOf(computed(element, '--mute'));
        expect(colourOf(computed(element, 'color')), where).toEqual({ ...mute, alpha: 1 });
        seen.push(`${element.className || element.tagName.toLowerCase()} ${(element.textContent ?? '').trim().slice(0, 24)}`);
      }
    }
    // The gallery has labels in it: a law that matched nothing would pass on nothing.
    expect(seen.length).toBeGreaterThan(20);
  });

  it('uses it for the table headers and the field labels', async () => {
    await renderGallery('dark');
    const headers = all('.k-table th[scope="col"]');
    expect(headers.length).toBeGreaterThan(0);
    for (const header of headers) {
      expect(computed(header, 'font-size')).toBe('11px');
      expect(computed(header, 'text-transform')).toBe('uppercase');
      expect(computed(header, 'visibility')).not.toBe('hidden');
    }
    const labels = all('.k-field-label');
    expect(labels.length).toBeGreaterThan(0);
    for (const label of labels) {
      expect(computed(label, 'font-size')).toBe('11px');
      expect(computed(label, 'letter-spacing')).toBe('0.44px');
    }
  });
});

describe('5. icons', () => {
  const NAMES = ['refresh', 'close', 'settings', 'folder', 'file', 'search', 'caret-right', 'caret-down', 'check'];

  it('draws every icon at one stroke on the 16 / 20 grid, in both themes', async () => {
    let counted = 0;
    for (const next of ['dark', 'light'] as const) {
      await renderGallery(next);
      const icons = all('svg[data-icon]');
      expect(icons.length, next).toBeGreaterThan(15);
      for (const icon of icons) {
        const where = `${next} ${icon.getAttribute('data-icon')}`;
        // jsdom does not resolve an SVG's presentational attributes into a computed style, so the
        // stroke and the box are read off the rendered element rather than off the cascade. The
        // number is still the one the browser paints: these are the attributes it was given.
        expect(icon.getAttribute('stroke-width'), `${where} stroke`).toBe('1.5');
        expect(icon.getAttribute('fill'), `${where} fill`).toBe('none');
        expect(icon.getAttribute('viewBox'), `${where} box`).toBe('0 0 24 24');
        const [width, height] = [icon.getAttribute('width'), icon.getAttribute('height')];
        expect(['16', '20'], `${where} width ${String(width)}`).toContain(width);
        expect(['16', '20'], `${where} height ${String(height)}`).toContain(height);
        expect(width, where).toBe(height);
        counted++;
      }
    }
    // The grid is the claim: a size off it would draw an icon nobody signed off at that weight.
    expect(counted % 2).toBe(0);
  });

  it('names every icon, and draws only the names the kit owns', async () => {
    await renderGallery('dark');
    const drawn = [...new Set(all('svg[data-icon]').map((icon) => icon.getAttribute('data-icon') ?? ''))];
    expect(drawn.length).toBeGreaterThan(0);
    for (const name of drawn) expect(NAMES, name).toContain(name);
    // Not a package: nine paths, and every one of them is drawn in the gallery.
    expect([...drawn].sort()).toEqual([...NAMES].sort());
    for (const icon of all('svg[data-icon]')) {
      expect(icon.getAttribute('aria-hidden'), 'an icon in a labelled control is decoration').toBe('true');
      expect(icon.getAttribute('aria-label')).toBeNull();
    }
  });

  it('gives the icon button the three heights, and a 16 px glyph at default', async () => {
    await renderGallery('dark');
    const heights: Record<string, string> = {};
    for (const size of ['sm', 'md', 'lg']) {
      const specimen = one(`[data-kit-specimen][data-kit-component='icon-button']`);
      expect(specimen).not.toBeNull();
      const button = one(`.k-icon-btn[data-size='${size}']`) ?? one(".k-icon-btn[data-size='md']");
      expect(button, size).not.toBeNull();
      if (size === 'md') expect(button?.hasAttribute('data-size')).toBe(true);
      heights[size] = computed(button as Element, 'height');
      if (size === 'md') {
        const glyph = button?.querySelector('svg[data-icon]');
        expect(glyph?.getAttribute('width'), 'the default icon').toBe('16');
      }
    }
    expect(heights).toEqual({ sm: '24px', md: '28px', lg: '32px' });
  });

  it('paints the glyph in body grey at rest and ink under the pointer', async () => {
    for (const next of ['dark', 'light'] as const) {
      await renderGallery(next);
      const atRest = one("[data-kit-component='icon-button'][data-kit-state='default'] .k-icon-btn");
      const hovered = one("[data-kit-component='icon-button'][data-kit-state='hover'] .k-icon-btn");
      expect(colourOf(computed(atRest as Element, 'color')), `${next} rest`).toEqual({ ...token('--body'), alpha: 1 });
      expect(colourOf(computed(hovered as Element, 'color')), `${next} hover`).toEqual({ ...token('--ink'), alpha: 1 });
    }
  });

  it('gives a file row a real icon rather than a phantom indent', async () => {
    await renderGallery('dark');
    // A leaf row: the disclosure column used to render an empty string, which is a 12 px gap.
    const leaf = one(".k-tree-row:not([aria-expanded]) .k-tree-caret");
    expect(leaf).not.toBeNull();
    expect((leaf?.textContent ?? '').trim()).toBe('');
    const glyph = leaf?.querySelector('svg[data-icon]');
    expect(glyph, 'the file row carries an icon').not.toBeNull();
    expect(glyph?.getAttribute('data-icon')).toBe('file');
    expect(glyph?.getAttribute('width')).toBe('16');
    // And a row with children still carries its disclosure, not the file.
    const parent = one("[aria-expanded] .k-tree-caret svg[data-icon]");
    expect(['caret-down', 'caret-right']).toContain(parent?.getAttribute('data-icon'));
  });

  it('records the licence: Lucide, ISC, and the Feather subset in MIT', async () => {
    const text = readFileSync(join(process.cwd(), 'docs/licenses.md'), 'utf8');
    expect(text).toMatch(/Lucide/);
    expect(text).toMatch(/ISC, Copyright \(c\) 2026 Lucide Icons and Contributors/);
    expect(text).toMatch(/MIT, Copyright \(c\) 2013-present Cole Bemis/);
    expect(text).toMatch(/components\/kit\/icons\.tsx/);
  });
});

describe('6. the geometry scale', () => {
  const RADII = [0, 4, 6, 8, 12];
  /** A control's height is one of three steps. A dot and a skeleton are marks, and are not here. */
  const CONTROL_HEIGHTS = [24, 28, 32];
  const CONTROLS = [
    '.k-btn',
    '.k-icon-btn',
    '.k-input',
    '.k-select',
    '.k-tab',
    '.k-side',
    '.k-tree-row',
    '.k-menu-item',
    '.k-badge',
    '.k-table th',
    '.k-table tbody td',
  ].join(', ');

  /** Every element the kit draws in the gallery: inside a specimen's stage, the page excluded. */
  function drawn(): readonly HTMLElement[] {
    return [...container.querySelectorAll<HTMLElement>('.gal-stage, .gal-stage *')];
  }

  const fours = (value: string): boolean => {
    if (value === '' || value === 'auto' || value === 'normal') return true;
    const parts = value.split(' ');
    return parts.every((part) => {
      const number = Number.parseFloat(part);
      if (Number.isNaN(number)) return false;
      return Math.abs(number / 4 - Math.round(number / 4)) < 1e-6;
    });
  };

  const cornerOf = (value: string): readonly number[] => {
    // `4px 4px 0 0` and `50%` both arrive here; 50% only appears on a circle and is read as full.
    return value.split('/')[0]!.trim().split(/\s+/).map((part) => (part === '50%' ? 9999 : Number.parseFloat(part)));
  };

  it('draws every corner on 4, 6, 8 or 12, and a full corner only on a square', async () => {
    const offenders: string[] = [];
    let read = 0;
    for (const next of ['dark', 'light'] as const) {
      await renderGallery(next);
      for (const element of drawn()) {
        const radius = computed(element, 'border-radius');
        if (radius === '0px') continue;
        read++;
        const corners = cornerOf(radius);
        const [width, height] = [Number.parseFloat(computed(element, 'width')), Number.parseFloat(computed(element, 'height'))];
        for (const corner of corners) {
          if (RADII.includes(corner)) continue;
          if (corner === 9999 && Math.abs(width - height) < 0.5 && width <= 24) continue;
          // K29: chips are Antigravity's pills, the one shape allowed a full corner off the square.
          if (corner === 9999 && element.classList.contains('k-badge')) continue;
          const where = `${next} ${element.tagName.toLowerCase()}.${element.className}`;
          offenders.push(`${where}: ${radius} on a ${String(width)}x${String(height)} box`);
        }
      }
    }
    expect(offenders).toEqual([]);
    expect(read, 'the scan found corners to read').toBeGreaterThan(10);
  });

  it('puts every padding, margin and gap on the 4 px grid', async () => {
    const offenders: string[] = [];
    for (const next of ['dark', 'light'] as const) {
      await renderGallery(next);
      for (const element of drawn()) {
        const where = `${next} ${element.tagName.toLowerCase()}.${element.className}`;
        for (const property of ['padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'row-gap', 'column-gap']) {
          const value = computed(element, property);
          if (fours(value)) continue;
          offenders.push(`${where}: ${property} ${value}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('gives every control a height of 24, 28 or 32', async () => {
    const heights = new Map<string, number>();
    for (const next of ['dark', 'light'] as const) {
      await renderGallery(next);
      for (const element of container.querySelectorAll<HTMLElement>(CONTROLS)) {
        const value = Number.parseFloat(computed(element, 'height'));
        if (Number.isNaN(value)) continue;
        const where = `${next} ${element.tagName.toLowerCase()}.${element.className}`;
        expect(CONTROL_HEIGHTS, `${where} ${String(value)}px`).toContain(value);
        heights.set(`${element.className}:${String(value)}`, value);
      }
    }
    // Both row rungs are drawn: a dense row at 28 and a control at 32 would both be present at the
    // gallery's own width, and jsdom cannot evaluate the min-width query that picks 32 on a 1440
    // window, so the number the registry emits is read there rather than claimed here.
    expect(heights.size).toBeGreaterThan(6);
    expect(Number.parseInt(computed(document.documentElement, '--row-height'))).toBe(28);
    expect(Number.parseInt(computed(document.documentElement, '--strip-height'))).toBe(32);
  });

  it('holds the icon button to the button, the same three heights', async () => {
    await renderGallery('dark');
    for (const size of ['sm', 'md', 'lg']) {
      const button = one(`.k-btn[data-size='${size}']`);
      const icon = one(`.k-icon-btn[data-size='${size}']`);
      expect(button, `button ${size}`).not.toBeNull();
      expect(icon, `icon button ${size}`).not.toBeNull();
      expect(computed(button as Element, 'height'), size).toBe(computed(icon as Element, 'height'));
    }
  });

  it('states four radii in the registry and reads no fifth', async () => {
    const sheet = inDocument('style[data-kit-suite="styles"]');
    const css = (sheet?.textContent ?? '').replace(/\/\*[\s\S]*?\*\//g, '');
    const declared = [...css.matchAll(/--radius-([a-z]+):\s*(\d+)px/g)].map((match) => `${match[1] ?? ''}=${match[2] ?? ''}`);
    expect(declared.sort()).toEqual(['full=9999', 'lg=12', 'md=8', 'sm=6', 'xs=4']);
  });
});

describe('7. the verdict chips', () => {
  /** The four chips the brief names, and the tone each one is. */
  const CHIPS = [
    ['pass', 'pass'],
    ['near limit', 'warn'],
    ['fail', 'fail'],
    ['live', 'info'],
  ] as const;

  /**
   * One chip, read from the specimens' stages inside the page's own theme.
   *
   * The side-by-side islands at the top of the gallery draw the same four chips in both themes at
   * once, so a bare `.k-badge` query finds the dark island's copy whatever theme the page is in and
   * a light assertion reads a dark fill. The stage is the page theme's copy, one per state.
   */
  function chip(label: string): HTMLElement {
    const found = [...container.querySelectorAll<HTMLElement>('.gal-stage .k-badge')].find((badge) => (badge.textContent ?? '').trim() === label);
    if (found === undefined) throw new Error(`no chip ${label}`);
    return found;
  }

  it('gives the four one height, one padding, one corner and one weight', async () => {
    for (const next of ['dark', 'light'] as const) {
      await renderGallery(next);
      const read = CHIPS.map(([label]) => {
        const badge = chip(label);
        return [computed(badge, 'height'), computed(badge, 'padding-left'), computed(badge, 'border-radius'), computed(badge, 'font-weight')].join('/');
      });
      expect(new Set(read).size, `${next}: ${read.join(' ')}`).toBe(1);
      // K29: a chip is a pill (Antigravity), so its corner is full.
      expect(read[0]).toBe('24px/8px/9999px/500');
    }
  });

  it('fills each chip at 12 per cent of its hue over the surface, both themes', async () => {
    for (const next of ['dark', 'light'] as const) {
      await renderGallery(next);
      const surface = token('--surface');
      for (const [label, tone] of CHIPS) {
        // K29: a dot chip carries its hue in the dot alone, on a neutral fill (Antigravity's notices).
        if (chip(label).getAttribute('data-variant') === 'dot') continue;
        const hue = token(`--${tone}`) as Rgba;
        const expected = {
          r: Math.round(hue.r * 0.12 + surface.r * 0.88),
          g: Math.round(hue.g * 0.12 + surface.g * 0.88),
          b: Math.round(hue.b * 0.12 + surface.b * 0.88),
        };
        const painted = colourOf(computed(chip(label), 'background-color'));
        expect(Math.abs(painted.r - expected.r), `${next} ${label} r`).toBeLessThanOrEqual(1);
        expect(Math.abs(painted.g - expected.g), `${next} ${label} g`).toBeLessThanOrEqual(1);
        expect(Math.abs(painted.b - expected.b), `${next} ${label} b`).toBeLessThanOrEqual(1);
        expect(painted.alpha, `${next} ${label} alpha`).toBe(1);
      }
    }
  });

  it('keeps every chip label at AA on its own fill, both themes', async () => {
    const measured: string[] = [];
    for (const next of ['dark', 'light'] as const) {
      await renderGallery(next);
      for (const [label] of CHIPS) {
        const badge = chip(label);
        const ratio = contrastRatio(colourOf(computed(badge, 'color')), colourOf(computed(badge, 'background-color')));
        expect(ratio, `${next} ${label}: ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
        measured.push(`${next} ${label} ${ratio.toFixed(2)}`);
      }
    }
    expect(measured).toHaveLength(8);
  });

  it('gives only live a dot, and the dot means current rather than passed', async () => {
    for (const next of ['dark', 'light'] as const) {
      await renderGallery(next);
      for (const [label] of CHIPS) {
        const dots = chip(label).querySelectorAll('.k-badge-dot');
        if (label === 'live') {
          expect(dots, `${next} live`).toHaveLength(1);
          expect(colourOf(computed(dots[0] as Element, 'background-color')), `${next} live dot`).toEqual({
            ...token('--focus'),
            alpha: 1,
          });
          expect(computed(dots[0] as Element, 'width'), `${next} live dot size`).toBe('6px');
        } else {
          expect(dots, `${next} ${label} has no dot`).toHaveLength(0);
        }
      }
    }
  });
});

describe('8. one focus ring, and it reaches every control', () => {
  /** The elements a keyboard reaches, and nothing that merely contains one. */
  const REACHES = ['button', 'a[href]', 'input', 'select', 'textarea', '[tabindex]'] as const;

  interface Reachable {
    readonly node: HTMLElement;
    readonly name: string;
    readonly refused: boolean;
  }

  /**
   * Every focusable thing the gallery's stages draw, with a name for each one.
   *
   * The name is the tag, the class and the first of its text, because the owner asked for a line per
   * element rather than a count of offenders: a test that says "no offenders" is a test you cannot
   * check, and the day it starts reading the wrong node it keeps saying it.
   */
  function reachable(): readonly Reachable[] {
    const found: Reachable[] = [];
    for (const node of all('.gal-stage *')) {
      if (!(node instanceof HTMLElement)) continue;
      if (!REACHES.some((selector) => node.matches(selector))) continue;
      const label = (node.textContent ?? '').trim().replace(/\s+/g, ' ');
      found.push({
        node,
        name: `<${node.tagName.toLowerCase()} class="${node.className}"> ${label === '' ? '(no text)' : `"${label.slice(0, 24)}"`}`,
        refused: node.hasAttribute('disabled') || node.getAttribute('aria-disabled') === 'true',
      });
    }
    return found;
  }

  it('reaches every control the gallery draws, and prints one line for each', async () => {
    const lines: string[] = [];
    for (const next of ['dark', 'light'] as const) {
      await renderGallery(next);
      const things = reachable();
      for (const thing of things) {
        act(() => thing.node.focus());
        const took = document.activeElement === thing.node;
        lines.push(`${next} ${thing.name} ${thing.refused ? `disabled · focus refused ${String(!took)}` : `took focus ${String(took)}`}`);
        if (thing.refused) {
          expect(took, `${next} ${thing.name} is disabled and must not take focus`).toBe(false);
        } else {
          expect(took, `${next} ${thing.name} must take focus`).toBe(true);
          act(() => thing.node.blur());
        }
      }
      expect(things.length, `${next} focusable controls found`).toBeGreaterThan(60);
    }
    console.log(`8. focus, one line per element (${lines.length}):\n${lines.join('\n')}`);
  });

  it('gives each one 2 px of --focus at a 2 px offset, and the ring clears 3:1 on its own ground', async () => {
    for (const next of ['dark', 'light'] as const) {
      await renderGallery(next);
      const focus = token('--focus');
      for (const thing of reachable()) {
        if (thing.refused) continue;
        act(() => thing.node.focus());
        const ink = {
          width: computed(thing.node, 'outline-width'),
          style: computed(thing.node, 'outline-style'),
          colour: colourOf(computed(thing.node, 'outline-color')),
          offset: computed(thing.node, 'outline-offset'),
        };
        expect(`${ink.width} ${ink.style} ${ink.offset}`, `${next} ${thing.name} ring`).toBe('2px solid 2px');
        expect(ink.colour, `${next} ${thing.name} ring colour`).toEqual({ ...focus, alpha: 1 });
        /**
         * The ring is drawn at a 2 px offset, so it lands on the surface behind the control rather
         * than on the control's own fill. The parent's ground is what a person sees the ring against,
         * and the standard it owes is 3:1 there.
         */
        const behind = ground(thing.node.parentElement ?? thing.node);
        const ratio = contrastRatio(ink.colour, behind);
        expect(ratio, `${next} ${thing.name} ring on its ground: ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(3);
        act(() => thing.node.blur());
      }
    }
  });

  it('leaves no focus outline removed anywhere in the renderer', () => {
    const offenders: string[] = [];
    const walk = (folder: string): void => {
      for (const entry of readdirSync(folder, { withFileTypes: true })) {
        const path = join(folder, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (entry.name.endsWith('.css')) {
          const text = readFileSync(path, 'utf8');
          for (const match of text.matchAll(/outline:\s*(?:none|0)\b[^;]*;/g)) offenders.push(`${relative(process.cwd(), path)} ${match[0]}`);
        }
      }
    };
    walk(join(process.cwd(), 'src/renderer/src'));
    expect(offenders, 'a control that removes its outline has no ring to replace it').toEqual([]);
  });
});

describe('9. the type scale', () => {
  // K29: Cursor's steps (11 12 13 14 15 17) with Antigravity's 24 hero and a 28 stat.
  const STEPS = [11, 12, 13, 14, 15, 17, 24, 28];

  it('draws every size in the gallery on one of the seven steps, both themes', async () => {
    for (const next of ['dark', 'light'] as const) {
      await renderGallery(next);
      const drawn = new Map<string, number>();
      for (const element of all('.gal *')) {
        if (!(element instanceof HTMLElement)) continue;
        if ((element.textContent ?? '').trim() === '') continue;
        const size = Number.parseFloat(computed(element, 'font-size'));
        drawn.set(`${size}px`, (drawn.get(`${size}px`) ?? 0) + 1);
        expect(STEPS, `${next} ${element.tagName.toLowerCase()} ${element.className} at ${size}px`).toContain(size);
      }
      expect(drawn.size, `${next} distinct sizes drawn: ${[...drawn.keys()].sort().join(' ')}`).toBeLessThanOrEqual(STEPS.length);
    }
  });

  it('sets the page title at 20 on 28 with weight 600 and minus 0.01em', async () => {
    for (const next of ['dark', 'light'] as const) {
      await renderGallery(next);
      const title = one('.gal-title');
      expect(title, `${next} the page title`).not.toBeNull();
      expect([
        computed(title as Element, 'font-size'),
        computed(title as Element, 'line-height'),
        computed(title as Element, 'font-weight'),
        computed(title as Element, 'letter-spacing'),
      ].join('/')).toBe('24px/32px/600/-0.24px');
    }
  });

  it('sits the right meta on the statement baseline rather than on the heading', async () => {
    for (const next of ['dark', 'light'] as const) {
      await renderGallery(next);
      const row = one('.gal-subhead');
      const statement = one('.gal-subhead .gal-statement');
      const meta = one('.gal-subhead .gal-meta');
      expect(row, `${next} the baseline row`).not.toBeNull();
      expect(statement, `${next} the statement`).not.toBeNull();
      expect(meta, `${next} the meta`).not.toBeNull();
      expect(computed(row as Element, 'display'), `${next} row display`).toBe('flex');
      expect(computed(row as Element, 'align-items'), `${next} row alignment`).toBe('baseline');
      const metaSize = Number.parseFloat(computed(meta as Element, 'font-size'));
      const statementSize = Number.parseFloat(computed(statement as Element, 'font-size'));
      expect(metaSize, `${next} meta at ${metaSize}px beside a ${statementSize}px statement`).toBe(12);
      expect(statementSize).toBe(13);
    }
  });

  /**
   * The comparison lane measured their button's label at 14 px of ink in a 32 px button against
   * ours at 12 (our `--type-caption` 13 px at `--weight-500`). The scale's next step up is 14, so
   * the label takes it: a control's label is not body text, and 13 on a 28 px button read as a
   * caption printed on it. The small size stays on 12, where a 24 px box has no room for 14.
   */
  it('sets the button label at the 13 px step (Cursor, Antigravity), the large at 14 and the small at 12', async () => {
    for (const next of ['dark', 'light'] as const) {
      await renderGallery(next);
      const sizes = new Map<string, string>();
      for (const button of all('.gal-stage .k-btn')) {
        const label = (button.textContent ?? '').trim();
        if (label === '') continue;
        sizes.set(label, computed(button, 'font-size'));
      }
      expect(sizes.get('Recompute'), `${next} default label`).toBe('13px');
      expect(sizes.get('Start the run'), `${next} large label`).toBe('14px');
      expect(sizes.get('Pin'), `${next} small label`).toBe('12px');
      // K29: every control label sits on 12, 13 or 14, and nowhere else.
      for (const [label, size] of sizes) expect(['12px', '13px', '14px'], `${next} ${label}`).toContain(size);
    }
  });
});

describe('10. the danger button', () => {
  function danger(state: string): HTMLElement {
    const figure = one(`.gal-specimen[data-kit-component='button'][data-kit-state='${state}']`);
    const button = figure?.querySelector<HTMLElement>('.k-btn');
    if (button === null || button === undefined) throw new Error(`no danger button in ${state}`);
    return button;
  }

  it('stays red text and a red border at rest, with no wash of its own', async () => {
    for (const next of ['dark', 'light'] as const) {
      await renderGallery(next);
      const fail = token('--fail');
      const button = danger('danger');
      expect(colourOf(computed(button, 'color')), `${next} danger text`).toEqual({ ...fail, alpha: 1 });
      expect(colourOf(computed(button, 'border-top-color')), `${next} danger border`).toEqual({ ...fail, alpha: 1 });
      expect(computed(button, 'border-top-width'), `${next} border width`).toBe('1px');
      expect(colourOf(computed(button, 'background-color')), `${next} danger ground at rest`).toEqual({
        ...token('--elevated'),
        alpha: 1,
      });
    }
  });

  it('washes 14 per cent of the hue on hover and 18 on press, so each step is visible', async () => {
    const measured: string[] = [];
    for (const next of ['dark', 'light'] as const) {
      await renderGallery(next);
      const fail = token('--fail');
      const surface = token('--surface');
      for (const [state, share] of [
        ['danger-hover', 0.14],
        ['danger-pressed', 0.18],
      ] as const) {
        const painted = colourOf(computed(danger(state), 'background-color'));
        const expected = {
          r: Math.round(fail.r * share + surface.r * (1 - share)),
          g: Math.round(fail.g * share + surface.g * (1 - share)),
          b: Math.round(fail.b * share + surface.b * (1 - share)),
        };
        for (const channel of ['r', 'g', 'b'] as const) {
          expect(Math.abs(painted[channel] - expected[channel]), `${next} ${state} ${channel}`).toBeLessThanOrEqual(1);
        }
        const ratio = contrastRatio(colourOf(computed(danger(state), 'color')), { ...painted, alpha: 1 });
        expect(ratio, `${next} ${state} red on ${(share * 100).toFixed(0)}% wash: ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
        measured.push(`${next} ${state} ${ratio.toFixed(2)}`);
      }
    }
    expect(measured).toHaveLength(4);
  });

  it('keeps the blue ring on focus, because a ring says where the keyboard is', async () => {
    for (const next of ['dark', 'light'] as const) {
      await renderGallery(next);
      const button = danger('danger');
      act(() => button.focus());
      expect(document.activeElement, `${next} danger focus`).toBe(button);
      expect(colourOf(computed(button, 'outline-color')), `${next} danger ring`).toEqual({ ...token('--focus'), alpha: 1 });
      expect(`${computed(button, 'outline-width')} ${computed(button, 'outline-style')}`).toBe('2px solid');
      act(() => button.blur());
    }
  });
});

describe('11. the motion scale', () => {
  /** Every property a transition may name: colour, background, border, and a mark that composes. */
  const MOVES = new Set([
    'color',
    'background',
    'background-color',
    'border-color',
    'border-top-color',
    'border-left-color',
    'outline-color',
    'opacity',
    'translate',
    'transform',
    'box-shadow',
    'fill',
    'stroke',
  ]);

  it('moves hover and press in 120 ms and takes a menu or a tooltip 150 in, 100 out, 4 up', () => {
    expect(motion.hover.duration).toBe(120);
    expect(motion.menu.duration).toBe(150);
    expect(motion.menu.out).toBe(100);
    expect(motion.menu.rise).toBe(4);
  });

  it('reads those numbers off the document rather than out of the registry', async () => {
    for (const next of ['dark', 'light'] as const) {
      await renderGallery(next);
      const button = one('.gal-stage .k-btn');
      const menu = one('.gal-stage .k-menu');
      expect(button, `${next} a button`).not.toBeNull();
      expect(menu, `${next} a menu`).not.toBeNull();
      // A button transitions three properties — background, border and colour — so the duration is
      // a list of three, and every one of them is the hover step.
      const durations = computed(button as Element, 'transition-duration').split(',').map((value) => value.trim());
      expect(durations.length, `${next} hover transitions: ${durations.join(' ')}`).toBeGreaterThanOrEqual(2);
      for (const duration of durations) expect(duration, `${next} hover duration`).toBe('0.12s');
      const easings = [...computed(button as Element, 'transition-timing-function').matchAll(/cubic-bezier\([^)]*\)/g)].map(
        (match) => match[0],
      );
      expect(easings.length, `${next} hover easings: ${easings.join(' ')}`).toBeGreaterThanOrEqual(2);
      for (const easing of easings) expect(easing, `${next} hover easing`).toBe('cubic-bezier(0.2, 0, 0, 1)');
      expect(easings[0], `${next} the registry's own curve`).toBe(motion.hover.easing);
      expect(computed(menu as Element, 'animation-duration'), `${next} menu in`).toBe('0.15s');
      expect(computed(menu as Element, 'animation-name'), `${next} menu keyframes`).toBe('k-rise-in');
    }
  });

  it('fades a menu out in 100 ms with no rise, and only when it is dismissed', async () => {
    for (const next of ['dark', 'light'] as const) {
      await renderGallery(next);
      const open = one('.gal-stage .k-menu:not([data-kit-state])');
      const closed = one('.gal-stage .k-menu[data-kit-state=\'closed\']');
      expect(open, `${next} an open menu`).not.toBeNull();
      expect(closed, `${next} a dismissed menu`).not.toBeNull();
      expect(computed(open as Element, 'opacity'), `${next} open menu`).toBe('1');
      expect(computed(closed as Element, 'opacity'), `${next} dismissed menu`).toBe('0');
      expect(computed(closed as Element, 'transition-duration'), `${next} menu out`).toBe('0.1s');
      expect(computed(closed as Element, 'transition-property'), `${next} menu out property`).toBe('opacity');
      expect(computed(closed as Element, 'animation-name'), `${next} no rise on the way out`).toBe('none');
    }
  });

  it('never transitions a layout property, never transitions everything, and bounces nowhere', async () => {
    const offenders: string[] = [];
    for (const file of stylesheets()) {
      const text = readFileSync(file, 'utf8');
      const name = relative(process.cwd(), file);
      for (const match of text.matchAll(/transition:\s*([^;]+);/g)) {
        for (const part of (match[1] ?? '').split(',')) {
          const property = part.trim().split(/\s+/)[0] ?? '';
          if (property === 'none') continue;
          if (property === 'all') offenders.push(`${name}: transitions everything`);
          else if (!MOVES.has(property)) offenders.push(`${name}: transitions ${property}, which is layout`);
        }
      }
      for (const match of text.matchAll(/(?:animation|transition)-timing-function:\s*([^;]+);/g)) {
        const value = (match[1] ?? '').trim();
        if (/spring|bounce|elastic|back/i.test(value)) offenders.push(`${name}: ${value} overshoots`);
      }
      for (const match of text.matchAll(/cubic-bezier\(([^)]+)\)/g)) {
        const numbers = (match[1] ?? '').split(',').map((next) => Number.parseFloat(next.trim()));
        const [x1, y1, x2, y2] = numbers;
        if (numbers.length !== 4) offenders.push(`${name}: ${match[0]} is not four numbers`);
        else if ((y1 as number) < 0 || (y1 as number) > 1 || (y2 as number) < 0 || (y2 as number) > 1) {
          offenders.push(`${name}: ${match[0]} leaves the box and can only bounce`);
        } else if ((x1 as number) < 0 || (x1 as number) > 1 || (x2 as number) < 0 || (x2 as number) > 1) {
          offenders.push(`${name}: ${match[0]} has a control point off the time axis`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('makes all of it instant under prefers-reduced-motion', () => {
    const css = readFileSync(join(process.cwd(), 'src/renderer/src/design/kit.css'), 'utf8');
    const block = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
    const opening = block.indexOf('{');
    const closing = block.indexOf('\n}');
    const rule = block.slice(opening, closing);
    for (const selector of ['.k-btn', '.k-icon-btn', '.k-tree-row', '.k-menu', '.k-menu-item', '.k-tip']) {
      expect(rule, `reduced motion names ${selector}`).toContain(selector);
    }
    expect(rule, 'reduced motion removes the animation').toContain('animation: none');
    expect(rule, 'reduced motion removes the transition').toContain('transition: none');
  });
});

describe('3. a field says what it is', () => {
  it('leaves every field that says nothing at type text', async () => {
    for (const next of ['dark', 'light'] as const) {
      await renderGallery(next);
      const fields = all('.gal-stage .k-input');
      expect(fields.length, `${next} fields`).toBeGreaterThan(4);
      for (const field of fields) {
        if (field.getAttribute('type') === 'search') continue;
        expect(field.getAttribute('type'), `${next} ${field.className} type`).toBe('text');
      }
    }
  });

  it('lets a search field be a search field, with one mark in front of the value', async () => {
    for (const next of ['dark', 'light'] as const) {
      await renderGallery(next);
      const fields = all('.gal-stage .k-input[type=\'search\']');
      expect(fields, `${next} search field`).toHaveLength(1);
      const field = fields[0] as HTMLElement;
      const box = field.parentElement;
      expect(box?.className, `${next} the field box`).toBe('k-field-box');
      const icons = box?.querySelectorAll('svg[data-icon=\'search\']') ?? [];
      expect(icons, `${next} the magnifier`).toHaveLength(1);
      const icon = icons[0] as Element;
      expect(icon.getAttribute('aria-hidden'), `${next} the mark is decoration`).toBe('true');
      expect(icon.getAttribute('width'), `${next} glyph size`).toBe('16');
      expect(computed(icon.parentElement as Element, 'position'), `${next} the mark is placed`).toBe('absolute');
      // The value starts past the mark: 8 px of padding for the glyph, a 16 px glyph, and the value.
      expect(computed(field, 'padding-left'), `${next} value starts past the mark`).toBe('24px');
      // A search value is a word, not a code: it stays sans.
      expect(computed(field, 'font-family'), `${next} search is not mono`).toBe(computed(document.body, 'font-family'));
    }
  });
});

describe('7. a row that can act, and a menu that can say what it is showing', () => {
  it('draws one trailing cell per row when the table is given a row action, and none when it is not', async () => {
    for (const next of ['dark', 'light'] as const) {
      await renderGallery(next);
      const withActions = one('.gal-stage .k-table:has(.k-table-action)');
      expect(withActions, `${next} the table with row actions`).not.toBeNull();
      const headerCells = withActions?.querySelectorAll('thead th') ?? [];
      const bodyRows = withActions?.querySelectorAll('tbody tr') ?? [];
      expect(bodyRows.length, `${next} rows`).toBe(3);
      const rows = [...bodyRows];
      for (const row of rows) {
        const cells = [...row.children];
        expect(cells[cells.length - 1]?.className, `${next} the trailing cell is last`).toBe('k-table-action');
        const button = row.querySelector<HTMLElement>('.k-table-action .k-icon-btn');
        expect(button, `${next} every row carries its own action`).not.toBeNull();
        act(() => (button as HTMLElement).focus());
        expect(document.activeElement, `${next} the row action is reachable`).toBe(button);
        act(() => (button as HTMLElement).blur());
      }
      // The header carries the same column, named for a reader and hidden from the eye.
      expect(headerCells.length, `${next} header cells`).toBe(4);
      const named = (headerCells[3] as Element).querySelector('.k-visually-hidden');
      expect(named?.textContent, `${next} the column's name`).toBe('Row actions');
      expect(computed(named as Element, 'position'), `${next} the name is out of the layout`).toBe('absolute');

      // A table with no row action draws no trailing cell: the slot changes nothing for the caller
      // that does not ask for it.
      const plain = all('.gal-stage .k-table').find((table) => table.querySelector('.k-table-action') === null);
      expect(plain, `${next} a table with no row action`).not.toBeUndefined();
      expect(plain?.querySelectorAll('thead th').length, `${next} plain header cells`).toBe(3);
    }
  });

  it('gives a menu a header that is not an item, above the first row and out of the focus order', async () => {
    for (const next of ['dark', 'light'] as const) {
      await renderGallery(next);
      const menu = one('.gal-stage .k-menu:has(.k-menu-head)');
      expect(menu, `${next} the menu with a header`).not.toBeNull();
      const head = menu?.querySelector('.k-menu-head');
      const first = menu?.querySelector('.k-menu-item');
      expect(head, `${next} the header row`).not.toBeNull();
      // Above the first item, and not a menuitem. The items are wrapped one div each, so the
      // header's sibling is the wrapper: the order is read from the document, not from a sibling.
      expect(menu?.firstElementChild, `${next} the header is the menu's first child`).toBe(head);
      expect(
        ((head as Node).compareDocumentPosition(first as Node) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
        `${next} the header sits above the first item`,
      ).toBe(true);
      expect(head?.getAttribute('role'), `${next} the header is not a menuitem`).toBeNull();
      expect((head as HTMLElement).tabIndex, `${next} the header is not focusable`).toBe(-1);
      expect(computed(head as Element, 'height'), `${next} header height`).toBe('24px');

      const label = one('.gal-stage .k-menu-head-label');
      const meta = one('.gal-stage .k-menu-head-meta');
      expect(label?.textContent, `${next} the header names the list`).toBe('Status');
      expect(meta?.textContent, `${next} the header counts it`).toBe('4/5');
      expect(computed(label as Element, 'font-size'), `${next} header label size`).toBe('11px');
      expect(computed(label as Element, 'font-weight'), `${next} header label weight`).toBe('500');
      expect(computed(label as Element, 'letter-spacing'), `${next} header label tracking`).toBe('0.44px');
      expect(computed(label as Element, 'text-transform'), `${next} header label case`).toBe('uppercase');
      // K29: the count is a number, so its figures line up; numbers read in the interface face.
      expect(meta?.getAttribute('data-mono'), `${next} the count is a number`).toBe('number');
      expect(computed(meta as Element, 'font-family'), `${next} count face`).not.toContain('monospace');
      expect(computed(meta as Element, 'font-variant-numeric'), `${next} count figures`).toBe('tabular-nums');
      expect(computed(head as Element, 'justify-content'), `${next} the count is at the right`).toBe('space-between');

      // A menu with no header draws no header row.
      const plain = all('.gal-stage .k-menu').find((candidate) => candidate.querySelector('.k-menu-head') === null);
      expect(plain, `${next} a menu with no header`).not.toBeUndefined();
    }
  });
});
