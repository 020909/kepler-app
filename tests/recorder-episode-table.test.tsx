/**
 * The episode table, over a dataset the recorder wrote rather than one that arrived.
 *
 * This is the proof the brief asks for that is not a number in a log: the real station, mounted over
 * the real table, drawing a row per take it did not know about an hour ago. No picture is evidence
 * here — the probe is the DOM, read after the render, and every row's episode index is asserted
 * against the dataset's own metadata.
 */
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { readDatasetIndex } from '../src/main/lerobot/index.ts';
import { RecorderSession, type RecorderDriver } from '../src/main/recorder/session.ts';
import { EpisodeStation } from '../src/renderer/src/stations/episode/EpisodeStation.tsx';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import type { DatasetIndex } from '../src/shared/lerobot.ts';
import type { RigAnswer, RigReset, RigState } from '../src/main/rig/agent.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TAKES = 4;
const FRAMES = 24;
const VIEWPORT = { height: 400, rowHeight: 24 };

const ROOT = path.join(os.tmpdir(), `kepler-recorder-table-${process.pid}`);

function arena(): RecorderDriver {
  let at = 0;
  let joints = [100, 100];
  return {
    state: async (): Promise<RigAnswer<RigState>> => ({
      ok: true,
      value: {
        at,
        joints: [...joints],
        gripper: null,
        episode: 0,
        frame: null,
        framesProduced: 0,
        framesDropped: 0,
        periods: [50],
        coverage: 0.5,
        succeeded: false,
        reset: null,
      },
    }),
    act: async (commanded) => {
      joints = [...commanded];
      at += 50;
      return { ok: true, value: { joints: [...joints] } };
    },
    reset: async (): Promise<RigAnswer<RigReset>> => ({
      ok: true,
      value: { episode: 0, pose: [100, 100], approachSteps: 0, gripperOpen: null, progress: 1, stage: 'done', done: true },
    }),
  };
}

let index: DatasetIndex;
let root: Root;
let container: HTMLDivElement;

beforeAll(async () => {
  await rm(ROOT, { recursive: true, force: true });
  const driver = arena();
  const session = new RecorderSession({
    userData: ROOT,
    pace: 'manual',
    lookup: () => ({
      driver,
      facts: {
        name: 'simulator',
        simulation: true,
        rigId: 'sim-arena',
        kind: 'simulated',
        clock: 'monotonic',
        declaredFps: 20,
        cameras: [{ id: 'overhead', serial: null, width: 340, height: 340, fps: 10, calibratedAt: '2026-11-30T09:00:00.000Z', calibrated: true }],
        jointNames: ['effector.x', 'effector.y'],
      },
    }),
    task: async () => ({ task: 'push the T block to the target', refusal: null }),
  });
  const opened = await session.open();
  if (!opened.ok) throw new Error(opened.refusal);
  for (let take = 0; take < TAKES; take += 1) {
    await session.startTake();
    for (let frame = 0; frame < FRAMES; frame += 1) await session.step();
    if (take === 2) await session.discard('grasp-slipped');
    else await session.keep();
  }
  if (session.root === null) throw new Error('no dataset was written');
  index = await readDatasetIndex(session.root);
  const probe = {
    root: session.root,
    episodes: index.info.totalEpisodes,
    frames: index.info.totalFrames,
    fps: index.info.fps,
    recorded: index.info.recorded === null || index.info.recorded === undefined ? null : {
      driver: index.info.recorded.driver.name,
      clock: index.info.recorded.driver.clock,
      cameras: index.info.recorded.cameras.length,
      takes: index.info.recorded.takes.map((take) => ({ index: take.index, status: take.status, reason: take.reason })),
    },
  };
  await writeFile(path.join(ROOT, 'probe.json'), `${JSON.stringify(probe, null, 2)}\n`, 'utf8');
}, 60_000);

afterAll(async () => {
  await rm(ROOT, { recursive: true, force: true });
});

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  useKeplerStore.setState({ dataset: { status: 'idle' }, order: 'index', selection: null });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(element: ReactElement): void {
  act(() => root.render(element));
}

describe('the episode table over a recorded session', () => {
  it('draws one row per take the recorder wrote', () => {
    act(() => useKeplerStore.getState().loadDataset(index, 'recording'));
    render(<EpisodeStation viewport={VIEWPORT} />);
    const rows = [...container.querySelectorAll<HTMLElement>('.episode-row')];
    expect(rows.map((row) => Number(row.dataset.episode))).toEqual([0, 1, 2, 3]);
    const probe = {
      rows: rows.map((row) => Number(row.dataset.episode)),
      facts: container.querySelector('.episode-facts')?.textContent ?? '',
    };
    // The probe is the evidence: the DOM after the render, not a picture of it.
    expect(probe.facts).toContain('4 episodes');
    expect(probe.facts).toContain('recorded by simulator');
    expect(probe.facts).toContain('3 of 4 takes kept');
    expect(probe.rows).toEqual([0, 1, 2, 3]);
  });

  it('carries the dataset’s own take rows, so the discarded one is named in the record', () => {
    expect(index.info.recorded?.takes.map((take) => take.status)).toEqual(['kept', 'kept', 'discarded', 'kept']);
    expect(index.info.recorded?.takes[2]?.reason).toBe('grasp-slipped');
  });
});
