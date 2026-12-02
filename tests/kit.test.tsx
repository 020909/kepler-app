// @vitest-environment jsdom
/**
 * The kit, and the gallery that proves it.
 *
 * K21.9's test is here and K21.14's is beside it, because they are the same claim from two sides:
 * the kit has to render every component in every state, and the gallery has to be the thing that
 * shows it. A gallery that quietly skipped a state would still be a page a person could look at and
 * believe, so the assertion walks the registry rather than a list written twice.
 *
 * The attributes asserted below are the ones the gallery, the capture probe and the stylesheet all
 * depend on. A component that renames `aria-selected` or drops `aria-label` fails here before it
 * reaches a frame.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GalleryStation } from '../src/renderer/src/stations/gallery/GalleryStation.tsx';
import { galleryHash, galleryRoute } from '../src/renderer/src/stations/gallery/gallery-route.ts';
import { KIT_COMPONENTS, statesOf, type KitName } from '../src/renderer/src/components/kit/registry.ts';
import { STATIONS } from '../src/renderer/src/design/shell.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.documentElement.removeAttribute('data-theme');
});

async function renderGallery(theme: 'dark' | 'light' = 'dark', anchor: string | null = null): Promise<HTMLElement> {
  await act(async () => {
    root.render(<GalleryStation route={{ theme, anchor }} />);
  });
  return container;
}

const query = (selector: string): HTMLElement | null => container.querySelector<HTMLElement>(selector);
const queryAll = (selector: string): readonly HTMLElement[] => [...container.querySelectorAll<HTMLElement>(selector)];

describe('the kit', () => {
  it('is the twenty primitives the design brief lists, with no name twice', () => {
    expect(KIT_COMPONENTS).toHaveLength(20);
    expect(new Set(KIT_COMPONENTS.map((component) => component.name)).size).toBe(20);
    for (const component of KIT_COMPONENTS) {
      expect(component.states.length, component.name).toBeGreaterThan(0);
      expect(new Set(component.states).size, component.name).toBe(component.states.length);
    }
  });

  it('draws every state of every component, once each, with the label the registry asked for', async () => {
    await renderGallery();
    const missing: string[] = [];
    for (const component of KIT_COMPONENTS) {
      const section = query(`[data-gallery-section='${component.name}']`);
      expect(section, component.name).not.toBeNull();
      for (const state of component.states) {
        const specimen = query(`[data-kit-specimen][data-kit-component='${component.name}'][data-kit-state='${state}']`);
        if (specimen === null) {
          missing.push(`${component.name}: ${state}`);
          continue;
        }
        expect(specimen.querySelector('figcaption')?.textContent, `${component.name} ${state} label`).toBe(state);
        expect(specimen.querySelector('.gal-stage')?.children.length, `${component.name} ${state} specimen`).toBeGreaterThan(0);
      }
    }
    expect(missing).toEqual([]);
  });

  it('counts each section against the registry, so a missing state is visible on the page too', async () => {
    await renderGallery();
    for (const component of KIT_COMPONENTS) {
      const count = query(`[data-gallery-count='${component.name}']`);
      expect(count?.textContent, component.name).toContain(`${String(component.states.length)} of ${String(component.states.length)}`);
    }
  });

  it('renders the gallery from the manifest it publishes, which is the registry itself', async () => {
    await renderGallery();
    const manifest = query('#gallery-manifest')?.getAttribute('data-gallery-manifest');
    expect(manifest).not.toBeNull();
    const parsed = JSON.parse(manifest ?? '{}') as { step: string; components: { name: string; states: string[] }[] };
    expect(parsed.step).toBe('K21.14');
    expect(parsed.components.map((one) => one.name)).toEqual(KIT_COMPONENTS.map((one) => one.name));
    for (const [index, component] of KIT_COMPONENTS.entries()) {
      expect(parsed.components[index]?.states).toEqual([...component.states]);
    }
  });

  /**
   * The attributes, component by component.
   *
   * Written as one table rather than twenty tests so a change to a component's contract is one edit
   * and the reason it exists — the gallery, the probe and the stylesheet all read these — stays in
   * one place.
   */
  it('keeps the class and attribute contract each component promises', async () => {
    await renderGallery();
    const specimen = (name: KitName, state: string): HTMLElement => {
      const found = query(`[data-kit-specimen][data-kit-component='${name}'][data-kit-state='${state}'] .gal-stage`);
      if (found === null) throw new Error(`no specimen ${name} ${state}`);
      return found;
    };

    // Button: a variant, a size, and the two disabled states a still frame can show.
    expect(specimen('button', 'primary').querySelector('.k-btn')?.getAttribute('data-variant')).toBe('primary');
    expect(specimen('button', 'small').querySelector('.k-btn')?.getAttribute('data-size')).toBe('sm');
    expect(specimen('button', 'disabled').querySelector('.k-btn')?.hasAttribute('disabled')).toBe(true);
    expect(specimen('button', 'busy').querySelector('.k-btn')?.getAttribute('aria-busy')).toBe('true');
    expect(specimen('button', 'busy').querySelector('.k-spinner')).not.toBeNull();

    // Icon button: a label, because a glyph is not a name.
    expect(specimen('icon-button', 'default').querySelector('.k-icon-btn')?.getAttribute('aria-label')).toBe('Refresh');

    // Input: invalid is aria-invalid and a described-by, not a class.
    const invalid = specimen('input', 'invalid').querySelector('.k-input');
    expect(invalid?.getAttribute('aria-invalid')).toBe('true');
    const describedBy = invalid?.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    expect(container.querySelector(`#${CSS.escape(describedBy ?? '')}`)?.className).toBe('k-field-error');
    expect(specimen('input', 'with-hint').querySelector('.k-field-hint')).not.toBeNull();

    // Select: a real control with a real list.
    expect(specimen('select', 'default').querySelector('select.k-select')?.tagName).toBe('SELECT');

    // Tabs: a tablist, a selected tab, and the state attribute on the tab that shows one.
    const tabs = specimen('tabs', 'segmented').querySelector("[role='tablist']");
    expect(tabs?.getAttribute('aria-label')).toBe('Project views');
    expect(tabs?.getAttribute('data-variant')).toBe('segmented');
    expect(tabs?.querySelectorAll("[role='tab']")).toHaveLength(2);
    expect(tabs?.querySelector("[role='tab'][aria-selected='true']")?.textContent).toBe('Report');
    expect(specimen('tabs', 'hover').querySelector("[role='tab'][data-kit-state='hover']")).not.toBeNull();

    // Sidebar item: the current one is aria-current.
    expect(specimen('sidebar-item', 'current').querySelector('.k-side')?.getAttribute('aria-current')).toBe('true');
    expect(specimen('sidebar-item', 'current').querySelector('.k-side-count')?.textContent).toBe('12');

    // Tree row: a treeitem with a level, a disclosure and a selection.
    const expanded = specimen('tree-row', 'default').querySelector('.k-tree-row');
    expect(expanded?.getAttribute('role')).toBe('treeitem');
    expect(expanded?.getAttribute('aria-level')).toBe('1');
    expect(expanded?.getAttribute('aria-expanded')).toBe('true');
    expect(specimen('tree-row', 'level-2').querySelector('.k-tree-row')?.getAttribute('data-level')).toBe('2');
    expect(specimen('tree-row', 'selected').querySelector('.k-tree-row')?.getAttribute('aria-selected')).toBe('true');

    // Table: a caption, row headers, a sorted column and a selected row.
    const table = specimen('table', 'default').querySelector('table.k-table');
    expect(table?.querySelector('caption')?.textContent).toBe('Episodes');
    expect(table?.querySelectorAll('th[scope=col]')).toHaveLength(3);
    expect(table?.querySelector('th[data-numeric=true]')).not.toBeNull();
    expect(
      specimen('table', 'sorted').querySelector("th[aria-sort='descending']"),
    ).not.toBeNull();
    expect(
      specimen('table', 'selected').querySelector("tbody tr[aria-selected='true']"),
    ).not.toBeNull();
    expect(specimen('table', 'empty').querySelector('.k-table-empty')).not.toBeNull();

    // Panel: a head, a body, a foot, and a collapsed one with no body.
    const panel = specimen('panel', 'default').querySelector('.k-panel');
    expect(panel?.getAttribute('aria-label')).toBe('Run');
    expect(panel?.querySelector('.k-panel-title')).not.toBeNull();
    expect(panel?.querySelector('.k-panel-body')).not.toBeNull();
    expect(specimen('panel', 'with-foot').querySelector('.k-panel-foot')).not.toBeNull();
    expect(specimen('panel', 'with-actions').querySelector('.k-panel-actions')).not.toBeNull();
    expect(specimen('panel', 'collapsed').querySelector('.k-panel-body')).toBeNull();

    // Dock: pinned to an edge, said in an attribute.
    expect(specimen('dock', 'right').querySelector('.k-dock')?.getAttribute('data-edge')).toBe('right');
    expect(specimen('dock', 'bottom').querySelector('.k-dock')?.getAttribute('data-edge')).toBe('bottom');

    // Toolbar: a toolbar role, a label, a separator, and a disabled state.
    expect(specimen('toolbar', 'default').querySelector("[role='toolbar']")?.getAttribute('aria-label')).toBe('Table');
    expect(specimen('toolbar', 'with-separator').querySelector("[role='separator']")).not.toBeNull();
    expect(specimen('toolbar', 'disabled').querySelector("[role='toolbar']")?.getAttribute('aria-disabled')).toBe('true');

    // Menu: menuitems, a checkable one, a disabled one, a rule and a destructive tone.
    expect(specimen('menu', 'default').querySelector("[role='menu']")).not.toBeNull();
    expect(specimen('menu', 'checked').querySelector("[role='menuitemcheckbox'][aria-checked='true']")).not.toBeNull();
    expect(specimen('menu', 'disabled').querySelector("[role='menuitem'][aria-disabled='true']")).not.toBeNull();
    expect(specimen('menu', 'separator').querySelector("[role='separator']")).not.toBeNull();
    expect(specimen('menu', 'danger').querySelector("[data-tone='danger']")).not.toBeNull();

    // Tooltip: a tooltip role and the placement it claims.
    expect(specimen('tooltip', 'above').querySelector("[role='tooltip']")?.getAttribute('data-placement')).toBe('above');
    expect(specimen('tooltip', 'below').querySelector("[role='tooltip']")?.getAttribute('data-placement')).toBe('below');

    // Dialog: a named dialog, a body, a foot, a dangerous tone and a busy one.
    const dialog = specimen('dialog', 'default').querySelector("[role='dialog']");
    const labelled = dialog?.getAttribute('aria-labelledby');
    expect(labelled).toBeTruthy();
    expect(container.querySelector(`#${CSS.escape(labelled ?? '')}`)?.textContent).toBe('Recompute the checks');
    expect(dialog?.querySelector('.k-dialog-body')).not.toBeNull();
    expect(dialog?.querySelector('.k-dialog-foot')).not.toBeNull();
    expect(specimen('dialog', 'danger').querySelector("[data-tone='danger']")).not.toBeNull();
    expect(specimen('dialog', 'busy').querySelector("[role='dialog']")?.getAttribute('aria-busy')).toBe('true');

    // Toast: a live region, a tone, an action and a dismissed state.
    expect(specimen('toast', 'info').querySelector("[role='status']")?.getAttribute('data-tone')).toBe('info');
    expect(specimen('toast', 'fail').querySelector("[data-tone='fail'] .k-toast-dot")).not.toBeNull();
    expect(specimen('toast', 'with-action').querySelector('.k-toast-action')).not.toBeNull();
    expect(specimen('toast', 'dismissed').querySelector("[data-dismissed='true']")).not.toBeNull();

    // Badge: a tone and a variant on every one.
    expect(specimen('badge', 'pass').querySelector('.k-badge')?.getAttribute('data-tone')).toBe('pass');
    expect(specimen('badge', 'dot').querySelector('.k-badge-dot')).not.toBeNull();
    expect(specimen('badge', 'count').querySelector('.k-badge')?.getAttribute('data-variant')).toBe('count');

    // Empty state: a title, a line, and the action when there is one.
    expect(specimen('empty-state', 'default').querySelector('.k-empty-title')?.textContent).toBe('Nothing is open');
    expect(specimen('empty-state', 'default').querySelector('.k-empty-line')).not.toBeNull();
    expect(specimen('empty-state', 'with-action').querySelector('.k-empty-action')).not.toBeNull();

    // Skeleton: hidden from the reader, and a shape it names.
    expect(specimen('skeleton', 'block').querySelector('.k-skeleton')?.getAttribute('data-shape')).toBe('block');
    expect(specimen('skeleton', 'circle').querySelector('.k-skeleton')?.getAttribute('aria-hidden')).toBe('true');
    expect(specimen('skeleton', 'paragraph').querySelectorAll('.k-skeleton')).toHaveLength(4);

    // Status bar: a segment per fact, with the verdict tone on the one that has it.
    expect(specimen('status-bar', 'with-verdict').querySelectorAll('.k-status-seg')).toHaveLength(3);
    expect(specimen('status-bar', 'with-verdict').querySelector("[data-tone='pass']")).not.toBeNull();
    expect(specimen('status-bar', 'busy').querySelector("[data-busy='true']")).not.toBeNull();

    // Split pane: a separator that can be reached from the keyboard.
    const handle = specimen('split-pane', 'horizontal').querySelector("[role='separator']");
    expect(handle?.getAttribute('aria-orientation')).toBe('vertical');
    expect(handle?.getAttribute('tabindex')).toBe('0');
    expect(specimen('split-pane', 'vertical').querySelector('.k-split')?.getAttribute('data-orientation')).toBe('vertical');
  });

  it('says the same component set in both themes, because a state is not a theme', async () => {
    await renderGallery('dark');
    const dark = queryAll('[data-kit-specimen]').length;
    act(() => root.unmount());
    root = createRoot(container);
    await renderGallery('light');
    expect(queryAll('[data-kit-specimen]').length).toBe(dark);
    expect(queryAll('[data-gallery-island]').map((island) => island.getAttribute('data-theme'))).toEqual(['dark', 'light']);
  });
});

describe('the gallery route', () => {
  it('is not a station, so the rail cannot reach it', () => {
    expect(STATIONS.map((station) => station.id)).not.toContain('gallery');
    expect(STATIONS).toHaveLength(9);
  });

  it('mounts only from a hash that names it', () => {
    expect(galleryRoute('')).toBeNull();
    expect(galleryRoute('#dataset=/lab/lerobot/pusht')).toBeNull();
    expect(galleryRoute('#gallery=dark')).toEqual({ theme: 'dark', anchor: null });
    expect(galleryRoute('#gallery=light')).toEqual({ theme: 'light', anchor: null });
    expect(galleryRoute('#gallery=dark&anchor=table')).toEqual({ theme: 'dark', anchor: 'table' });
  });

  it('writes the hash it reads, so a scene and a route cannot drift apart', () => {
    expect(galleryRoute(galleryHash('light'))).toEqual({ theme: 'light', anchor: null });
    expect(galleryRoute(galleryHash('dark', 'menu'))).toEqual({ theme: 'dark', anchor: 'menu' });
  });

  it('names the theme on the page it mounts', async () => {
    await renderGallery('light');
    expect(query('.gal')?.getAttribute('data-gallery-theme')).toBe('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(query("[data-gallery-theme-label]")?.textContent).toBe('light');
  });
});
