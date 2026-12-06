// @vitest-environment jsdom
/**
 * The accessibility pass: axe-core over every surface the shell mounts.
 *
 * `docs/accessibility.md` is the record; this file is the run that produces it. Each entry below
 * is a surface `App.tsx` can put on the screen, rendered the way the rest of this suite renders it
 * — jsdom, the real component tree, the store set to the state that opens it — and audited with
 * axe-core's WCAG 2.1 A and AA rule set. The action surface, the crash notice and the safe-mode
 * notice are mounted with their own props because the shell reaches them through a bridge this
 * environment does not have; the component is the same one the shell renders.
 *
 * What jsdom cannot do is said out loud rather than hidden: there is no layout and no canvas, so
 * axe marks anything that needs a computed box or a painted pixel incomplete, and this test
 * reports those as `not judged` beside the pass instead of counting them as clean. Contrast is the
 * one that matters; `docs/accessibility.md` names where it is covered instead.
 */
import axe from 'axe-core';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../src/renderer/src/App.tsx';
import { CrashNotice } from '../src/renderer/src/components/CrashNotice.tsx';
import { SafeModeNotice } from '../src/renderer/src/components/SafeModeNotice.tsx';
import { STATION_IDS } from '../src/renderer/src/design/shell.ts';
import { ActionSurface } from '../src/renderer/src/stations/actions/ActionSurface.tsx';
import { ACTION_ENTRIES } from '../src/renderer/src/stations/actions/action-fixtures.ts';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import { useLoopRun } from '../src/renderer/src/state/loop-run.ts';
import { useWorkbench } from '../src/renderer/src/state/workbench.ts';
import type { DatasetIndex } from '../src/shared/lerobot.ts';
import type { Verdict } from '../src/shared/verdict.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** WCAG 2.1 A and AA, which is what a serious finding is measured against here. */
const AXE = { runOnly: { type: 'tag' as const, values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } };

interface Finding {
  readonly surface: string;
  readonly id: string;
  readonly impact: string;
  readonly help: string;
  readonly nodes: readonly string[];
}

const findings: Finding[] = [];
const incomplete: { surface: string; id: string; count: number; target: string }[] = [];
const judged: { surface: string; serious: number; nodes: number }[] = [];

/** A folder open on the table, from the index `tests/rail-availability.test.tsx` uses. */
const ROOT = '/lab/lerobot/pusht';

const INDEX: DatasetIndex = {
  root: ROOT,
  info: {
    codebaseVersion: 'v3.0',
    robotType: 'koch',
    totalEpisodes: 2,
    totalFrames: 200,
    totalTasks: 1,
    chunksSize: 1000,
    fps: 30,
    dataPath: 'data/chunk-{chunk}/{file}.parquet',
    videoPath: null,
    splits: {},
    features: {},
    videoKeys: [],
  },
  episodes: [
    { index: 0, length: 100, tasks: ['put the cube in the box'], datasetFrom: 0, datasetTo: 99, dataChunk: 0, dataFile: 0, videos: {} as never },
  ],
  tasks: ['put the cube in the box'],
  dataFiles: [],
  episodeFiles: [],
};

const ROWS = INDEX.episodes.map((episode) => ({
  index: episode.index,
  length: episode.length,
  tasks: episode.tasks,
  task: episode.tasks[0] ?? '',
  seed: null,
  success: null,
  coverage: null,
}));

/** One recorded judgement, so the palette has a row to draw and a kind to group. */
const VERDICT: Verdict = {
  id: 'v1',
  target: { kind: 'episode', id: 0 },
  value: 'fail',
  reason: 'camera-stall',
  actor: 'operator',
  at: '2026-12-02T12:00:00.000Z',
  supersedes: null,
};

let container: HTMLDivElement;
let root: Root;

function resetStore(): void {
  useWorkbench.setState({ root: null });
  useKeplerStore.setState({
    station: 'loop',
    dataset: { status: 'idle' },
    fossils: { status: 'idle' },
    selection: null,
    verdicts: [],
    terminalOpen: false,
    corpusOpen: false,
    reviewOpen: false,
    dataDiffOpen: false,
    sweepOpen: false,
    registryOpen: false,
    ladderOpen: false,
    intakeOpen: false,
    operationOpen: false,
    consentOpen: false,
  });
}

beforeEach(() => {
  resetStore();
  document.body.innerHTML = '';
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

/**
 * React roots do not unmount when their container is replaced. Leaving the previous shell mounted
 * left its window listeners alive across tests, and the capture-phase command-key listener of the
 * abandoned shell swallowed the next test's keystroke before the new shell saw it.
 */
afterEach(async () => {
  await act(async () => root.unmount());
});

afterAll(() => {
  const lines = judged.map((row) => `  ${row.surface}: ${row.serious} serious (${row.nodes} nodes audited)`);
  const unjudged = new Map<string, string[]>();
  for (const row of incomplete) {
    const list = unjudged.get(row.id) ?? [];
    if (!list.includes(`${row.surface} ×${row.count}`)) list.push(`${row.surface} ×${row.count} (${row.target})`);
    unjudged.set(row.id, list);
  }
  console.log(
    [
      'axe-core over every mounted surface',
      ...lines,
      `  TOTAL: ${judged.reduce((sum, row) => sum + row.serious, 0)} serious findings across ${judged.length} surfaces`,
      `  other findings: ${findings.filter((finding) => finding.impact !== 'serious' && finding.impact !== 'critical').length}`,
      '  not judged in jsdom (needs a painted box or a canvas):',
      ...[...unjudged].map(([id, surfaces]) => `    ${id}: ${surfaces.join(', ')}`),
    ].join('\n'),
  );
});

/**
 * Audits what is on the screen, and refuses a surface that is not there.
 *
 * `marker` is the element that proves the surface rendered at all: an audit of a panel that
 * returned null would be a clean result for a surface nobody looked at, which is the one way an
 * accessibility pass lies.
 */
async function audit(surface: string, marker: string): Promise<void> {
  expect(container.querySelector(marker), `${surface} did not render`).not.toBeNull();
  const results = await axe.run(container, AXE);
  const serious = results.violations.filter((violation) => violation.impact === 'serious' || violation.impact === 'critical');
  judged.push({ surface, serious: serious.length, nodes: results.passes.reduce((sum, pass) => sum + pass.nodes.length, 0) });
  for (const violation of results.violations) {
    findings.push({
      surface,
      id: violation.id,
      impact: violation.impact ?? 'unknown',
      help: violation.help,
      nodes: violation.nodes.map((node) => node.target.join(' ')),
    });
  }
  for (const result of results.incomplete) {
    incomplete.push({
      surface,
      id: result.id,
      count: result.nodes.length,
      target: result.nodes[0]?.target.join(' ') ?? '',
    });
  }
  expect(
    serious.map((violation) => `${violation.id}: ${violation.help} [${violation.nodes.map((node) => node.target.join(' ')).join(', ')}]`),
    `${surface} has a serious axe finding`,
  ).toEqual([]);
}

async function render(element: React.ReactElement = <App />): Promise<void> {
  await act(async () => root.render(element));
}

async function open(change: () => void): Promise<void> {
  await act(async () => {
    change();
    // A drawer that loads as it opens settles on a later tick; flushing here keeps its update
    // inside the act that opened it instead of landing between audits.
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe('axe over every surface the shell mounts', () => {
  it('the shell with each of the nine stations', async () => {
    await render();
    for (const station of STATION_IDS) {
      await open(() => useKeplerStore.getState().setStation(station));
      const live = document.querySelector(`.rail [data-station="${station}"]`);
      expect(live, `the rail has no ${station} control`).not.toBeNull();
      await audit(`station: ${station}`, `[aria-current="page"], .station, .record-window`);
    }
  });

  it('keeps a name on every rail control once its label is collapsed away', async () => {
    // jsdom does not evaluate the media query, so the collapsed rail is not a state this
    // environment can render — and that is exactly how three controls came to have no name at
    // 200% zoom, a failure the axe pass in a real Chromium found and this one could not. The guard
    // that survives here is the attribute: a control whose only name is a label the stylesheet
    // hides is a control with no name.
    await render();
    const controls = [...container.querySelectorAll('.rail button')];
    expect(controls.length).toBeGreaterThan(9);
    const unnamed = controls.filter((control) => {
      const named = control.getAttribute('aria-label') ?? control.getAttribute('aria-labelledby') ?? control.getAttribute('title');
      return named === null || named.trim() === '';
    });
    expect(unnamed.map((control) => control.className)).toEqual([]);
  });

  it('the command palette, open over the shell', async () => {
    await render();
    await open(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', metaKey: true, shiftKey: true, bubbles: true }));
    });
    await audit('command palette', '[data-command-palette]');
  });

  it('each drawer the shell can open', async () => {
    await render();
    const drawers: [string, () => void, string][] = [
      ['corpus drawer', () => useKeplerStore.getState().setCorpusOpen(true), '.corpus-scrim'],
      ['review queue', () => useKeplerStore.getState().setReviewOpen(true), '.review-scrim'],
      ['data diff drawer', () => useKeplerStore.getState().setDataDiffOpen(true), '.data-scrim'],
      ['sweep panel', () => useKeplerStore.getState().setSweepOpen(true), '.sweep-scrim'],
      ['registry drawer', () => useKeplerStore.getState().setRegistryOpen(true), '.reg-scrim'],
      ['ladder drawer', () => useKeplerStore.getState().setLadderOpen(true), '.ladder-scrim'],
      ['intake drawer', () => useKeplerStore.getState().setIntakeOpen(true), '.intake-scrim'],
      ['consent panel', () => useKeplerStore.getState().setConsentOpen(true), '.consent-scrim'],
      // K29: the agent is Home's thread in Ask mode, not a drawer; the sweep audits it there.
      [
        'agent thread',
        () => {
          useKeplerStore.getState().setStation('loop');
          useLoopRun.getState().showView('ask');
        },
        '[data-operation="thread"]',
      ],
    ];
    for (const [name, opener, marker] of drawers) {
      await open(opener);
      await audit(name, marker);
      await open(resetStore);
    }
  });

  it('the shell with a folder open: the table, the inspector and a palette with rows', async () => {
    useWorkbench.setState({ root: ROOT });
    await render();
    await open(() =>
      useKeplerStore.setState({
        dataset: { status: 'ready', index: INDEX, revision: 'v3.0', episodes: ROWS, rows: ROWS },
        selection: { kind: 'episode', episodeIndex: 0, position: 0 },
        verdicts: [VERDICT],
      }),
    );
    await audit('station: visualise, folder open', '.episodes, .episode-table, .station');
    await open(() => useKeplerStore.getState().setStation('data'));
    await audit('station: data, folder open', '.station, [data-data]');
    await open(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', metaKey: true, shiftKey: true, bubbles: true }));
    });
    expect(container.querySelectorAll('[role="option"]').length).toBeGreaterThan(0);
    await audit('command palette with rows', '[role="option"]');
  });

  it('the credential sheet, opened from the menu', async () => {
    await render();
    await open(() => {
      window.dispatchEvent(new CustomEvent('kepler:open-settings'));
    });
    await audit('credentials panel', '.cred');
  });

  it('the action surface, as the shell mounts it', async () => {
    await render(<ActionSurface entries={ACTION_ENTRIES} startOpen />);
    await audit('action surface', '.actions');
  });

  it('the notices a boot can carry', async () => {
    await render(<SafeModeNotice sentence="Kepler started without the GPU process, so the window is drawn in software." />);
    await audit('safe mode notice', '[data-safe-mode]');
    await open(resetStore);
    await render(<CrashNotice sentence="The window's renderer stopped (reason: killed) and Kepler reloaded the page." report="/tmp/crash-1.txt" />);
    await audit('crash notice', '[data-crash-notice]');
  });
});
