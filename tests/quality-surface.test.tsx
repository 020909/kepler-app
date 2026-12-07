// @vitest-environment jsdom
/**
 * The 0–100 score and the Surgery hand-off, tested through the DOM a person uses (A1).
 *
 * The points of this surface are all claims a screenshot cannot check: the pill shows the score, the
 * reasons are one click away and are the same sentences the rank was built from, the sort control
 * actually reorders rows, a preview action names the worst tenth, and the preview itself offers no
 * way to write anything.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DataStation, type DataAction } from '../src/renderer/src/stations/data/DataStation.tsx';
import type { DataReady } from '../src/renderer/src/stations/data/data.ts';
import type { DatasetRecord } from '../src/main/data/datasets.ts';
import type { DatasetQuality, EpisodeQuality } from '../src/main/data/quality.ts';
import { SurgeryPreview } from '../src/renderer/src/stations/data/SurgeryPreview.tsx';
import type { SurgeryPlan } from '../src/main/data/surgery.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DATASET: DatasetRecord = { id: 'ds-feedface', format: 'lerobot', episodes: 10, fps: 30, robot: 'so-101', licence: 'Apache-2.0' };

const SOURCE: DataReady = {
  status: 'ready',
  dataset: DATASET,
  root: '/lab/datasets/pick-cup',
  episodes: Array.from({ length: 10 }, (_, index) => ({
    index,
    length: index === 9 ? 900 : 100 + index * 10,
    success: null,
    skewMs: 4,
    tags: [],
  })),
  findings: [],
};

function measured(episode: number, score: number, flagged: boolean): EpisodeQuality {
  const reasons = flagged ? [{ code: 'idle' as const, points: 18, sentence: `Episode ${episode} holds still for 4.0 s at the end.` }] : [];
  return {
    episode,
    frames: 100,
    seconds: 10,
    idleHeadSeconds: 0,
    idleTailSeconds: flagged ? 4 : 0,
    frozenJoints: [],
    sparc: null,
    highFreqShare: null,
    gaps: 0,
    saturatedShare: 0,
    peakJerk: 1,
    deadShare: flagged ? 0.4 : 0,
    score,
    components: { idle: flagged ? 18 : 0, motion: 0, frozen: 0, gaps: 0, saturated: 0, short: 0, camera: 0 },
    reasons,
    flags: flagged
      ? [{ code: 'idle', line: '4.0 s idle', sentence: `Episode ${episode} holds still for 4.0 s at the end.`, weight: 0.4, at: 6 }]
      : [],
  };
}

/** Worst first, as the main process ranks it; episode 3 is the flagged tail and the worst score. */
const QUALITY: DatasetQuality = {
  root: SOURCE.root,
  fps: 30,
  unread: 0,
  line: '2 of 10 episodes flagged',
  sentence: 'two episodes hold still',
  episodes: [measured(3, 41, true), measured(7, 63, true), ...[0, 1, 2, 4, 5, 6, 8, 9].map((episode) => measured(episode, 100, false))],
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('the quality score on the Data station', () => {
  it('shows each episode its 0–100 score and opens the arithmetic on a click', () => {
    act(() => root.render(<DataStation source={SOURCE} quality={QUALITY} />));
    const pill = container.querySelector('[data-quality-score="41"]') as HTMLButtonElement;
    expect(pill).not.toBeNull();
    expect(pill.textContent).toBe('41');
    act(() => pill.click());
    const why = container.querySelector('[data-quality-why="3"]');
    expect(why).not.toBeNull();
    expect(why!.textContent).toContain('Episode 3: 41 / 100');
    expect(why!.textContent).toContain('Episode 3 holds still for 4.0 s at the end.');
    expect(why!.querySelector('[data-quality-component="idle"]')).not.toBeNull();
    act(() => (container.querySelector('[data-quality-why-close]') as HTMLButtonElement).click());
    expect(container.querySelector('[data-quality-why]')).toBeNull();
  });

  it('reorders the rows from the sort control, with worst quality first by default', () => {
    act(() => root.render(<DataStation source={SOURCE} quality={QUALITY} />));
    const firstRow = (): string | null => container.querySelector('[data-episode-row]')?.getAttribute('data-episode-row') ?? null;
    expect(firstRow()).toBe('3');
    // The sort is Kepler's own menu (7 Dec 2026): open it, then press an option.
    const choose = (key: string): void => {
      act(() => {
        (container.querySelector('[data-data-sort]') as HTMLElement).click();
      });
      act(() => {
        (document.querySelector(`[data-data-sort-option="${key}"]`) as HTMLElement).click();
      });
    };
    choose('frames');
    expect(firstRow()).toBe('9');
    choose('episode');
    expect(firstRow()).toBe('0');
  });

  it('offers the worst tenth to Surgery by name, and passes only those episodes', () => {
    const actions: DataAction[] = [];
    act(() => root.render(<DataStation source={SOURCE} quality={QUALITY} onAction={(action) => actions.push(action)} />));
    const button = container.querySelector('[data-surgery-preview]') as HTMLButtonElement;
    expect(button.textContent).toBe('Select worst 10% for Surgery');
    expect(button.getAttribute('title')).toContain('1 episode');
    expect(button.getAttribute('title')).toContain('worst 10%');
    act(() => button.click());
    expect(actions).toEqual([{ kind: 'surgery-preview', episodes: [3] }]);
  });
});

describe('the Surgery preview', () => {
  const plan: SurgeryPlan = {
    source: '/lab/datasets/pick-cup',
    target: '/lab/datasets/pick-cup-version-2',
    episodes: [3],
    trimStart: 0,
    trimEnd: 0,
    command: 'lerobot-edit-dataset --root /lab/datasets/pick-cup --new-root /lab/datasets/pick-cup-version-2 --delete-episodes 3',
    script: '',
    provenance: {
      format: 'kepler-surgery-v1',
      source: '/lab/datasets/pick-cup',
      target: '/lab/datasets/pick-cup-version-2',
      episodes: [3],
      trimStart: 0,
      trimEnd: 0,
      lerobot: '0.4.4',
      createdAt: '2026-12-06T00:00:00.000Z',
      scriptSha256: null,
      deleteCommand: 'lerobot-edit-dataset',
    },
    receipt: { format: 'kepler-surgery-receipt-v1', source: '/lab/datasets/pick-cup', target: '/lab/datasets/pick-cup-version-2', episodes: [3], trimStart: 0, trimEnd: 0, at: '2026-12-06T00:00:00.000Z', undo: 'Delete the derivative to undo.' },
    sentence: 'A preview only: LeRobot will write a new folder without episode 3.',
    undo: 'Delete /lab/datasets/pick-cup-version-2 to undo; the source is untouched.',
  };

  it('shows the target, the command and the undo, and offers no Apply button', () => {
    act(() => root.render(<SurgeryPreview plan={plan} onClose={() => undefined} />));
    expect(container.querySelector('[data-surgery-target]')!.textContent).toContain('pick-cup-version-2');
    expect(container.querySelector('[data-surgery-command]')!.textContent).toContain('--delete-episodes 3');
    expect(container.textContent).toContain('Preview only: Kepler wrote nothing here.');
    expect(container.textContent).toContain('Delete /lab/datasets/pick-cup-version-2 to undo');
    const labels = [...container.querySelectorAll('button')].map((button) => (button.textContent ?? '').toLowerCase());
    expect(labels.some((label) => label.includes('apply') || label.includes('delete') || label.includes('run it'))).toBe(false);
  });
});
