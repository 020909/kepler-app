import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLOSED,
  entryFromPreview,
  receiptLine,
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
    expect(step(chosen, 'confirm', entries)).toEqual({ phase: 'done', cursor: 0, chosen: 'scan-the-folder' });
    expect(step(step(chosen, 'confirm', entries), 'close', entries)).toEqual(CLOSED);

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
    // The surface stays with what happened, so a person sees the receipt, and only
    // Escape closes it.
    expect(container.querySelector('.actions')?.getAttribute('data-actions-phase')).toBe('done');
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(onRun).toHaveBeenCalledTimes(1);
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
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

describe('the registry reaches the list as its own preview', () => {
  it('maps a preview answer into an entry without paraphrasing it', () => {
    const entry = entryFromPreview({
      id: 'rescan-audit',
      title: 'rescan this folder',
      writes: true,
      confirms: true,
      preconditions: [{ code: 'dataset-open', sentence: 'a dataset is open', met: true }],
      runnable: true,
      result: { summary: 'audit: 22 episodes read, 6 flags', value: 'episode 88 · stall\nepisode 74 · drift', wrote: [] },
      refusal: null,
    });
    expect(entry.label).toBe('rescan this folder');
    expect(entry.preview?.text).toContain('audit: 22 episodes read');
    // The value is printed, not described.
    expect(entry.preview?.text).toContain('episode 88 · stall');
    expect(entry.refusal).toBeNull();
    // The registry's declaration decides, not a list of ids in the surface.
    expect(entry.writes).toBe(true);
  });

  it('uses the unmet precondition\'s own sentence as the refusal', () => {
    const entry = entryFromPreview({
      id: 'repin-reference',
      title: 'repin the reference set',
      writes: true,
      confirms: true,
      preconditions: [
        { code: 'dataset-open', sentence: 'a dataset is open', met: true },
        { code: 'revision-known', sentence: 'the dataset revision is known', met: false },
      ],
      runnable: false,
      result: null,
      refusal: null,
    });
    expect(entry.refusal?.code).toBe('revision-known');
    expect(entry.refusal?.sentence).toBe('the dataset revision is known');
    expect(entry.writes).toBe(true);
  });

  it('prints a receipt as what happened, including the paths that were written', () => {
    expect(
      receiptLine({ id: 'composed-change', ok: true, wrote: ['config/x.yaml'], summary: 'wrote one config', refusal: null }),
    ).toBe('wrote one config · wrote config/x.yaml');
    expect(
      receiptLine({ id: 'rescan-audit', ok: true, wrote: [], summary: 'scanned', refusal: null }),
    ).toBe('scanned · nothing was written');
    expect(
      receiptLine({ id: 'exclude-episode', ok: false, wrote: [], summary: 'nothing ran', refusal: { code: 'x', sentence: 'nothing ran' } }),
    ).toBe('nothing ran');
  });
});

describe('the fifth action previews what the claim becomes', () => {
  it('prints the counts from the view rather than counting excluded rows', () => {
    // Episode 9 is out twice, so rows would say 47 and the set says 48.
    const entry = entryFromPreview(
      {
        id: 'exclude-episode',
        title: 'exclude an episode from the reference set',
        preconditions: [{ code: 'set-pinned', sentence: 'a reference set is pinned', met: true }],
        runnable: true,
        result: {
          summary: 'exclude episode 7',
          value: {
            setRoot: '/tmp/lab/reference/pusht',
            datasetRepo: 'lerobot/pusht',
            datasetRevision: 'abc',
            pinnedCount: 50,
            entries: Array.from({ length: 48 }, () => ({})),
            excluded: [
              { episode: 7, reason: 'camera-stall', row: 'r1', actor: 'operator', at: 't' },
              { episode: 9, reason: 'cut-short', row: 'r2', actor: 'operator', at: 't' },
              { episode: 9, reason: 'cut-short', row: 'r3', actor: 'operator', at: 't' },
            ],
          },
          wrote: [],
        },
        refusal: null,
      },
      { id: 'exclude-episode', title: 'exclude an episode from the reference set', writes: true, confirms: true },
    );

    expect(entry.preview?.text).toContain('48 of 50 episodes still in the reference set, 3 episodes out');
    expect(entry.preview?.text).toContain('out: episode 7 · camera-stall');
    expect(entry.writes).toBe(true);
  });

  it("prints the registry's requirement sentence when the exclusion refuses", () => {
    const entry = entryFromPreview(
      {
        id: 'exclude-episode',
        title: 'exclude an episode from the reference set',
        preconditions: [{ code: 'set-pinned', sentence: 'a reference set is pinned', met: false }],
        runnable: false,
        result: null,
        refusal: { code: 'set-pinned', sentence: 'a reference set is pinned before an episode can leave it' },
      },
      { id: 'exclude-episode', title: 'exclude an episode from the reference set', writes: true, confirms: true },
    );
    expect(entry.refusal?.sentence).toBe('a reference set is pinned before an episode can leave it');
  });
});
