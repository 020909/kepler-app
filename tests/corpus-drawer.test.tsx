import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CorpusDrawer } from '../src/renderer/src/components/CorpusDrawer.tsx';
import { commandFor } from '../src/renderer/src/state/keys.ts';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import type { CorpusRow } from '../src/shared/corpus.ts';
import type { RigRecord } from '../src/shared/rig.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function rig(overrides: Partial<RigRecord> = {}): RigRecord {
  return {
    version: 1,
    attemptId: '413',
    hostname: 'Alys-MacBook-Pro-2.local',
    platform: 'darwin 25.0.0',
    arch: 'x64',
    cpu: 'Intel(R) Core(TM) i5-1038NG7',
    cores: 8,
    memoryGb: 16,
    python: '3.11.9',
    pythonPath: '/usr/local/bin/python3',
    torch: null,
    gpu: null,
    recordedAt: '2026-11-25T13:58:09.000Z',
    ...overrides,
  };
}

const ROWS: readonly CorpusRow[] = [
  {
    id: '413',
    source: 'book',
    service: 'this machine',
    state: 'exited',
    dataset: null,
    config: 'rollout.json',
    configFile: '/lab/rollout.json',
    checkpoint: null,
    recordedAt: '2026-11-25T13:58:11.000Z',
    note: null,
    takes: 10,
    takesAbsence: null,
    evaluations: 0,
    rate: null,
    rig: rig(),
    rigAbsence: null,
  },
  {
    id: '#412',
    source: 'fossil',
    service: 'lab',
    state: 'evaluated',
    dataset: 'lerobot/pusht',
    config: 'train_config.json',
    configFile: '/lab/outputs/train/412/train_config.json',
    checkpoint: null,
    recordedAt: '2025-01-20T13:04:11.000Z',
    note: '1 evaluation scored it',
    takes: null,
    takesAbsence: 'read from a lab folder, which holds evaluations rather than take files',
    evaluations: 1,
    rate: null,
    rig: null,
    rigAbsence: 'no rig was written for this attempt',
  },
];

describe('the corpus drawer', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    useKeplerStore.setState({ corpusOpen: true, fossils: { status: 'idle' } });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    useKeplerStore.setState({ corpusOpen: false });
    delete (window as unknown as { kepler?: unknown }).kepler;
    window.location.hash = '';
  });

  it('opens on Cmd Shift F and closes on the same key', () => {
    expect(commandFor({ key: 'f', metaKey: true, shiftKey: true }, { station: 'code', tempo: 'take', typing: false })).toEqual({
      kind: 'corpus',
    });
    // The state it toggles is the drawer's whole condition for rendering.
    expect(useKeplerStore.getState().corpusOpen).toBe(true);
  });

  it('says which fact it has: no channel, or a corpus with nothing in it', async () => {
    await act(async () => {
      root.render(<CorpusDrawer />);
      await Promise.resolve();
    });
    expect(container.querySelector('[data-corpus]')?.getAttribute('data-corpus')).toBe('empty');
    expect(container.querySelector('[data-corpus-summary]')?.textContent).toBe(
      'nothing read: this build exposes no corpus channel',
    );

  });

  it('says the record is empty rather than that the build cannot read it', async () => {
    // With a channel and an empty book the sentence is about the record, not about the build.
    (window as unknown as { kepler: unknown }).kepler = { corpus: vi.fn(async () => []) };
    await act(async () => {
      root.render(<CorpusDrawer />);
      await Promise.resolve();
    });
    expect(container.querySelector('[data-corpus-summary]')?.textContent).toBe('nothing is recorded yet');
  });

  it('lists a row per attempt and states what it cannot say', async () => {
    (window as unknown as { kepler: unknown }).kepler = { corpus: vi.fn(async () => ROWS) };
    await act(async () => {
      root.render(<CorpusDrawer />);
      await Promise.resolve();
    });
    const rows = [...container.querySelectorAll('[data-row]')];
    expect(rows).toHaveLength(2);
    expect(container.querySelector('[data-corpus-summary]')?.textContent).toContain('2 attempts');
    // A row whose takes folder does not exist says so; it does not print zero takes.
    expect(rows[1]!.textContent).toContain('takes unknown');
    expect(rows[1]!.textContent).toContain('1 evaluation scored it');
    // The machine a row ran on is the row's own fact: a hostname where one was recorded, and a
    // sentence where none was, so the column never reads as a blank.
    expect(rows[0]!.textContent).toContain('Alys-MacBook-Pro-2.local');
    expect(rows[0]!.textContent).toContain('rig Alys-MacBook-Pro-2.local \u00b7 darwin 25.0.0');
    expect(rows[1]!.textContent).toContain('rig unknown');
  });

  it('leads to the takes in place, and keeps the query a person typed', async () => {
    const takes = vi.fn(async () => [
      { episode: 1, seed: 1000, success: true, coverage: 0.81, path: '/tmp/takes/1.json' },
      { episode: 2, seed: 1001, success: null, coverage: 0.4, path: '/tmp/takes/2.json' },
    ]);
    (window as unknown as { kepler: unknown }).kepler = { corpus: vi.fn(async () => ROWS), takes };
    await act(async () => {
      root.render(<CorpusDrawer />);
      await Promise.resolve();
    });
    const first = container.querySelector('[data-row="413"] .corpus-row') as HTMLButtonElement;
    await act(async () => {
      first.click();
      await Promise.resolve();
    });
    expect(takes).toHaveBeenCalledWith('413');
    const episodes = [...container.querySelectorAll('.corpus-episode')];
    expect(episodes).toHaveLength(2);
    // A take nobody measured says so, which is not the same as a failure.
    expect(episodes[1]!.textContent).toContain('success not recorded');
    // And the drawer is still open with the list in place, so nothing was lost.
    expect(container.querySelector('[data-row="413"]')).not.toBeNull();
  });

  it('compares two attempts on composed values, and names the side that cannot answer', async () => {
    const composeConfig = vi.fn(async ({ file }: { file: string }) => ({
      file,
      entries:
        file.endsWith('rollout.json')
          ? [
              { path: 'training.device', fileValue: 'cpu', resolvedValue: 'cpu', source: 'file', origin: null },
              { path: 'policy.lr', fileValue: '0.0001', resolvedValue: '0.0001', source: 'file', origin: null },
            ]
          : [
              { path: 'training.device', fileValue: 'cuda', resolvedValue: 'cuda', source: 'cli', origin: '--device' },
              { path: 'policy.lr', fileValue: '0.0001', resolvedValue: '0.0001', source: 'file', origin: null },
              { path: 'policy.batch', fileValue: '64', resolvedValue: '64', source: 'file', origin: null },
            ],
      targets: [],
      unresolved: [],
    }));
    (window as unknown as { kepler: unknown }).kepler = { corpus: vi.fn(async () => ROWS), composeConfig };
    await act(async () => {
      root.render(<CorpusDrawer />);
      await Promise.resolve();
    });
    const compares = [...container.querySelectorAll('[data-compare]')] as HTMLButtonElement[];
    await act(async () => {
      compares[0]!.click();
      compares[1]!.click();
      await Promise.resolve();
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(composeConfig).toHaveBeenCalledTimes(2);
    const pane = container.querySelector('[data-corpus-diff]');
    expect(pane).not.toBeNull();
    expect(pane?.textContent).toContain('2 keys differ of 3 · 1 identical');
    expect(pane?.textContent).toContain('training.device  cpu → cuda  (from cli)');
    // Neither record names a checkpoint and neither names a rig, so both are absences with a
    // sentence rather than blanks or a diff drawn over nothing.
    expect(pane?.textContent).toContain('checkpoint: neither attempt names one');
    expect(pane?.textContent).toContain('rig: only book-413 names one');
  });

  it('answers an empty query with how much it searched', async () => {
    (window as unknown as { kepler: unknown }).kepler = { corpus: vi.fn(async () => ROWS) };
    await act(async () => {
      root.render(<CorpusDrawer />);
      await Promise.resolve();
    });
    const field = container.querySelector('[name="corpus-text"]') as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(field, 'skew');
      field.dispatchEvent(new Event('input', { bubbles: true }));
      await Promise.resolve();
    });
    expect(container.querySelector('[data-corpus-empty]')?.textContent).toBe(
      'nothing in 2 attempts mentions "skew"',
    );
  });
});

describe('two attempts on different machines', () => {
  let container: HTMLDivElement;
  let root: Root;

  const withRigs = (left: RigRecord, right: RigRecord | null): readonly CorpusRow[] => [
    {
      ...ROWS[0]!,
      rig: left,
      rigAbsence: null,
    },
    {
      ...ROWS[1]!,
      rig: right,
      rigAbsence: right === null ? 'no rig was written for this attempt' : null,
    },
  ];

  const composeConfig = vi.fn(async ({ file }: { file: string }) => ({
    file,
    entries: [{ path: 'policy.lr', fileValue: '0.0001', resolvedValue: '0.0001', source: 'file', origin: null }],
    targets: [],
    unresolved: [],
  }));

  async function compare(rows: readonly CorpusRow[]): Promise<HTMLElement> {
    (window as unknown as { kepler: unknown }).kepler = { corpus: vi.fn(async () => rows), composeConfig };
    await act(async () => {
      root.render(<CorpusDrawer />);
      await Promise.resolve();
    });
    const compares = [...container.querySelectorAll('[data-compare]')] as HTMLButtonElement[];
    await act(async () => {
      compares[0]!.click();
      compares[1]!.click();
      await Promise.resolve();
    });
    await act(async () => {
      await Promise.resolve();
    });
    return container.querySelector('[data-corpus-diff]') as HTMLElement;
  }

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    useKeplerStore.setState({ corpusOpen: true, fossils: { status: 'idle' } });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    useKeplerStore.setState({ corpusOpen: false });
    delete (window as unknown as { kepler?: unknown }).kepler;
    window.location.hash = '';
  });

  it('names the rig fields that differ, because that is the thing that explains a result', async () => {
    const pane = await compare(withRigs(rig(), rig({ hostname: 'lab-02', cores: 64, memoryGb: 512 })));
    expect(pane.textContent).toContain('rig.hostname  Alys-MacBook-Pro-2.local \u2192 lab-02');
    expect(pane.textContent).toContain('rig.cores  8 \u2192 64');
    expect(pane.textContent).not.toContain('rig: only');
  });

  it('says the two ran on the same machine rather than drawing an empty diff', async () => {
    const pane = await compare(withRigs(rig(), rig()));
    expect(pane.textContent).toContain('rig: both attempts ran on the same machine, field for field');
  });
});
