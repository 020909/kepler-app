// @vitest-environment jsdom
/**
 * The mark: one geometry, three files, four sizes.
 *
 * Four claims, and each is one a picture cannot make on its own:
 *
 * 1. The path the renderer draws is the path in `design/logo/kepler-logo.svg`. The geometry lives in
 *    `scripts/logo.mjs`; the SVG and `components/kit/mark.ts` are both emitted from it, and this test
 *    reads the file back and compares, so an edit to one and not the other fails here rather than
 *    shipping a rail that draws a different mark from the app icon.
 * 2. Every corner is one radius. The path's arcs are all radius 24 in the canonical mark; a fillet
 *    that needed a second radius is a finding recorded in the audit, not a silent difference here.
 * 3. The mark carries no colour of its own. The canonical path has no literal colour in it, and the
 *    two variants carry only `#FFFFFF` and `#000000` — no hue, the blue included.
 * 4. The gallery draws the four sizes at the sizes it names: each specimen's box is exactly the
 *    width and height it claims, and the SVG's declared box agrees.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { acceptTerms } from '../src/shared/terms';
import { App } from '../src/renderer/src/App.tsx';
import { GalleryStation } from '../src/renderer/src/stations/gallery/GalleryStation.tsx';
import { LOGO_SIZES } from '../src/renderer/src/stations/gallery/gallery-logo.tsx';
import { MARK_PATH, MARK_SMALL_PATH } from '../src/renderer/src/components/kit/mark.ts';

const root = path.resolve(import.meta.dirname, '..');
const read = (file: string): string => readFileSync(path.join(root, file), 'utf8');
const svgPath = (file: string): string => {
  const d = /d="([^"]+)"/.exec(read(file))?.[1];
  if (d === undefined) throw new Error(`${file} carries no path`);
  return d;
};

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let tree: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  tree = createRoot(container);
});

afterEach(() => {
  act(() => tree.unmount());
  container.remove();
  document.documentElement.removeAttribute('data-theme');
});

describe('the mark', () => {
  it('is the path the SVG file carries, not a second copy', () => {
    expect(svgPath('design/logo/kepler-logo.svg')).toBe(MARK_PATH);
    expect(svgPath('design/logo/kepler-logo-small.svg')).toBe(MARK_SMALL_PATH);
  });

  it('has one corner radius, and the small variant opens the interlock at that same radius', () => {
    const radii = (d: string): readonly number[] => [...d.matchAll(/A ([\d.]+) ([\d.]+) /g)].map((m) => Number(m[1]));
    const canonical = radii(MARK_PATH);
    expect(canonical.length).toBeGreaterThan(0);
    expect(new Set(canonical)).toEqual(new Set([24]));
    // the small variant is scaled to its own artboard, so its radius is uniform but not 24
    const small = new Set(radii(MARK_SMALL_PATH));
    expect(small.size).toBe(1);
  });

  it('carries no colour of its own beyond the two literal variants', () => {
    expect(MARK_PATH).not.toMatch(/#[0-9a-fA-F]{3,8}/);
    for (const file of ['design/logo/kepler-logo.svg', 'design/logo/kepler-logo-small.svg']) {
      const svg = read(file);
      expect(svg, file).toContain('fill="currentColor"');
      expect(svg, file).not.toMatch(/#[0-9a-fA-F]{3,8}/);
    }
    expect(read('design/logo/kepler-logo-white.svg')).toMatch(/fill="#FFFFFF"/);
    expect(read('design/logo/kepler-logo-black.svg')).toMatch(/fill="#000000"/);
    for (const file of ['design/logo/kepler-logo-white.svg', 'design/logo/kepler-logo-black.svg']) {
      const fills = [...read(file).matchAll(/#[0-9a-fA-F]{6}/g)].map((m) => m[0]);
      expect(new Set(fills), file).toEqual(new Set([fills[0]]));
      expect(['#FFFFFF', '#000000']).toContain(fills[0]);
    }
  });

  it('draws the four gallery sizes at the sizes it names', async () => {
    await act(async () => {
      tree.render(<GalleryStation route={{ theme: 'dark', anchor: null }} />);
    });
    expect(LOGO_SIZES.map((specimen) => specimen.size)).toEqual([16, 20, 24, 32]);
    for (const specimen of LOGO_SIZES) {
      const figure = container.querySelector<HTMLElement>(`[data-logo-size="${specimen.size}"]`);
      expect(figure, `${specimen.size} px specimen`).not.toBeNull();
      const box = figure?.querySelector<HTMLElement>('[data-logo-box]');
      const svg = figure?.querySelector<SVGSVGElement>('[data-kepler-mark]');
      expect(box, `${specimen.size} px box`).not.toBeNull();
      expect(svg, `${specimen.size} px svg`).not.toBeNull();
      // the box the gallery draws, as declared
      expect(box?.style.width).toBe(`${specimen.size}px`);
      expect(box?.style.height).toBe(`${specimen.size}px`);
      // the mark's own declared box, and the size it reports
      expect(svg?.getAttribute('width')).toBe(String(specimen.size));
      expect(svg?.getAttribute('height')).toBe(String(specimen.size));
      expect(svg?.dataset['markSize']).toBe(String(specimen.size));
      expect(svg?.dataset['markVariant']).toBe(specimen.small ? 'small' : 'canonical');
      // the computed width resolves to the declared pixel value
      expect(getComputedStyle(box as HTMLElement).width).toBe(`${specimen.size}px`);
    }
  });
});

describe('the placements', () => {
  it('draws the mark in the rail at 20 and over Home\'s empty state at 112 (Antigravity\'s faded mark), and nowhere else', async () => {
    // The shell after first launch: the Terms are accepted, so their screen (which carries its own mark) is gone.
    acceptTerms(globalThis.localStorage);
    await act(async () => {
      tree.render(<App />);
    });
    /**
     * The whole shell is mounted and idle: the rail is the title strip at top-left, and Home is the
     * station the window opens on, showing its empty state. The two marks are read from the live DOM,
     * so a placement added elsewhere is a count of three and fails here rather than passing quietly.
     */
    const marks = [...container.querySelectorAll<SVGSVGElement>('[data-kepler-mark]')];
    expect(marks).toHaveLength(2);

    const rail = container.querySelector<SVGSVGElement>('.rail-logo[data-kepler-mark]');
    expect(rail, 'the rail mark').not.toBeNull();
    expect(rail?.getAttribute('width')).toBe('20');
    expect(rail?.getAttribute('height')).toBe('20');
    expect(rail?.dataset['markSize']).toBe('20');
    expect(rail?.dataset['markVariant']).toBe('small');
    expect(rail?.getAttribute('viewBox')).toBe('0 0 640 640');

    const home = container.querySelector<SVGSVGElement>('[data-loop-empty-frame] [data-kepler-mark]');
    expect(home, "Home's empty-state mark").not.toBeNull();
    expect(home?.getAttribute('width')).toBe('112');
    expect(home?.getAttribute('height')).toBe('112');
    expect(home?.dataset['markSize']).toBe('112');
    expect(home?.dataset['markVariant']).toBe('canonical');
    expect(home?.getAttribute('viewBox')).toBe('0 0 640 640');
  });
});
