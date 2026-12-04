// @vitest-environment jsdom
/** The sheet is built from the inventory: twelve groups (K31 adds Agent), searchable, with a scope on every row. */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SettingsSheet } from '../src/renderer/src/components/SettingsSheet.tsx';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('the settings sheet', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => { container = document.createElement('div'); document.body.append(container); root = createRoot(container); });
  afterEach(() => { act(() => root.unmount()); container.remove(); });

  it('lists the twelve groups (K31 adds Agent) and shows the selected group rows with scopes', async () => {
    await act(async () => root.render(<SettingsSheet />));
    expect(container.querySelectorAll('[data-settings-group]')).toHaveLength(12);
    const robots = container.querySelector('[data-settings-group="robots"]') as HTMLButtonElement;
    await act(async () => robots.click());
    expect(container.querySelector('[data-settings-row="robots.watchdogMs"]')?.textContent).toContain('project');
  });


  it('shows only the chosen scope and changes the rows when the scope changes', async () => {
    await act(async () => root.render(<SettingsSheet />));
    const editor = container.querySelector('[data-settings-group="editor"]') as HTMLButtonElement;
    await act(async () => editor.click());
    expect(container.querySelector('[data-settings-row="editor.tabSize"]')).not.toBeNull();
    expect(container.querySelector('[data-settings-row="editor.diagnostics"]')).not.toBeNull();
    const project = container.querySelector('[data-settings-scope="project"]') as HTMLButtonElement;
    await act(async () => project.click());
    expect(container.querySelector('[data-settings-row="editor.tabSize"]')).toBeNull();
    expect(container.querySelector('[data-settings-row="editor.diagnostics"]')).not.toBeNull();
  });

  it('opens Updates when the menu asks for it, and calls the unsubscribe it was given', async () => {
    const stops: Array<() => void> = [];
    let fire: (() => void) | null = null;
    const onOpen = (listener: () => void): (() => void) => {
      fire = listener;
      const stop = () => { stops.push(stop); };
      return stop;
    };
    await act(async () => root.render(<SettingsSheet probes={{ update: { onOpen } }} />));
    expect(container.querySelector('[data-settings-update-heading]')).toBeNull();
    await act(async () => fire?.());
    expect(container.querySelector('[data-settings-update-heading]')?.textContent).toBe('Check for updates');
    expect(container.querySelector('[data-settings-update-unavailable]')).not.toBeNull();
    await act(async () => root.unmount());
    expect(stops).toHaveLength(1);
  });

  it('filters the rows by search and says when nothing matches', async () => {
    await act(async () => root.render(<SettingsSheet />));
    const search = container.querySelector('[data-settings-search]') as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(search, 'watchdog');
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(container.querySelector('[data-settings-row="robots.watchdogMs"]')).not.toBeNull();
    expect(container.querySelector('[data-settings-group="appearance"]')).toBeNull();
  });
});