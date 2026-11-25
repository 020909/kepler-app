import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLOSED,
  confirmLine,
  entryInFocus,
  listed,
  step,
  type ActionEntry,
} from '../src/renderer/src/stations/actions/actions.ts';
import { ACTION_ENTRIES } from '../src/renderer/src/stations/actions/action-fixtures.ts';
import { ActionSurface } from '../src/renderer/src/stations/actions/ActionSurface.tsx';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('the list is short on purpose', () => {
  it('leaves out an action nobody can preview', () => {
    const ids = listed(ACTION_ENTRIES).map((entry) => entry.id);
    expect(ids).toContain('scan-the-folder');
    expect(ids).not.toContain('record-the-take');
  });

  it('keeps a refused action in the list, because the refusal is what a person needs to read', () => {
    const refused = listed(ACTION_ENTRIES).find((entry) => entry.refusal !== null);
    expect(refused?.id).toBe('retarget-the-camera');
    expect(refused?.refusal?.code).toBe('no-anchorable-value');
  });
});

describe('choosing and confirming are two acts', () => {
  const entries = ACTION_ENTRIES;

  it('opens on Cmd K, and Escape closes it', () => {
    const open = step(CLOSED, 'open', entries);
    expect(open.phase).toBe('list');
    expect(step(open, 'close', entries)).toEqual({ phase: 'closed', cursor: 0, chosen: null });
  });

  it('choosing moves to the confirm step and runs nothing', () => {
    const open = step(CLOSED, 'open', entries);
    const chosen = step(open, 'choose', entries);
    expect(chosen.phase).toBe('confirm');
    expect(chosen.chosen).toBe('scan-the-folder');
    // A second Enter in the list is never a write: only the confirm step consumes it.
    expect(step(open, 'down', entries).phase).toBe('list');
  });

  it('confirms only inside the confirm step, and only for an action that would run', () => {
    const open = step(CLOSED, 'open', entries);
    const chosen = step(open, 'choose', entries);
    expect(step(chosen, 'confirm', entries)).toEqual({ phase: 'closed', cursor: 0, chosen: null });

    // The refused entry is choosable so its sentence can be read, and confirm is inert.
    const onRefused = step(step(step(CLOSED, 'open', entries), 'down', entries), 'choose', entries);
    expect(onRefused.chosen).toBe('compose-the-config');
    const refusedEntry = step(step(step(step(CLOSED, 'open', entries), 'down', entries), 'down', entries), 'choose', entries);
    expect(refusedEntry.chosen).toBe('retarget-the-camera');
    expect(step(refusedEntry, 'confirm', entries)).toEqual(refusedEntry);
  });

  it('backs out of confirm into the list rather than closing the surface', () => {
    const chosen = step(step(CLOSED, 'open', entries), 'choose', entries);
    const back = step(chosen, 'close', entries);
    expect(back.phase).toBe('list');
    expect(back.chosen).toBeNull();
    expect(back.cursor).toBe(0);
  });

  it('says out loud whether the confirm writes', () => {
    expect(confirmLine(entries[0] as ActionEntry)).toContain('writes nothing');
    expect(confirmLine(entries[2] as ActionEntry)).toContain('writes to the folder');
  });

  it('shows the entry in focus in both phases', () => {
    const open = step(CLOSED, 'open', entries);
    expect(entryInFocus(open, entries)?.id).toBe('scan-the-folder');
    expect(entryInFocus(step(open, 'choose', entries), entries)?.id).toBe('scan-the-folder');
  });
});

describe('the surface on screen', () => {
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
    vi.restoreAllMocks();
  });

  it('shows the preview of the entry under the cursor, and moves it with the arrow', () => {
    act(() => root.render(<ActionSurface entries={ACTION_ENTRIES} startOpen />));
    const preview = () => container.querySelector('.actions-preview-text')?.textContent ?? '';
    expect(preview()).toContain('22 episodes read');

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    });
    expect(preview()).toContain('batch_size: 16 → 32');
  });

  it('runs nothing on the choosing keystroke and everything on the confirming one', () => {
    const onRun = vi.fn();
    act(() => root.render(<ActionSurface entries={ACTION_ENTRIES} onRun={onRun} startOpen />));

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(onRun).not.toHaveBeenCalled();
    expect(container.querySelector('.actions')?.getAttribute('data-actions-phase')).toBe('confirm');
    expect(container.querySelector('.actions-confirm')?.textContent).toContain('reads and writes nothing');

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(onRun).toHaveBeenCalledTimes(1);
    expect(onRun.mock.calls[0]?.[0]).toMatchObject({ id: 'scan-the-folder' });
    expect(container.querySelector('.actions')).toBeNull();
  });

  it('cannot run a refused action, and says why in the entry before it is chosen', () => {
    const onRun = vi.fn();
    act(() => root.render(<ActionSurface entries={ACTION_ENTRIES} onRun={onRun} startOpen />));
    const refused = container.querySelector('.actions-entry[data-refused="yes"]');
    expect(refused?.textContent).toContain('this diagnostic names no key');
    expect(refused?.getAttribute('data-action')).toBe('retarget-the-camera');

    act(() => (refused as HTMLElement).click());
    expect(container.querySelector('.actions-confirm')?.textContent).toContain('refuses, so there is nothing to confirm');
    expect((container.querySelector('.actions-run') as HTMLButtonElement).disabled).toBe(true);
    expect(onRun).not.toHaveBeenCalled();
  });
});
