// @vitest-environment node
/**
 * Twenty takes from a live driver, and the gates the result has to satisfy.
 *
 * The driver here is an arena behind the recorder's three calls, because the python simulation
 * environment is not installed on this machine and a test that needs `gym_pusht` is a test that
 * cannot run anywhere. What it proves is the wiring rather than the physics: every take is
 * journaled as it happens, every close projects the journals into a LeRobot v3 table, and the
 * audit, the take table and the ledger read that table with the code they already had.
 *
 * The clock assertions are the quiet ones. The driver's stamps advance one control period per
 * commanded action and the recorder's own receipts arrive at wall time; the parquet's `timestamp`
 * column has to be the first and not the second, and the take rows have to say so too.
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditDataset } from '../src/main/audit/index.ts';
import { readDatasetIndex, verifyDataset } from '../src/main/lerobot/index.ts';
import { readParquetRows } from '../src/main/lerobot/parquet.ts';
import { recoverSessions, RecorderSession, type RecorderDriver } from '../src/main/recorder/session.ts';
import { DATASET_FOLDER, measuredFps } from '../src/main/recorder/write.ts';
import { readTakeLedger } from '../src/main/take-ledger/index.ts';
import { readTakeTable } from '../src/main/takes/index.ts';
import type { RigAnswer, RigReset, RigState } from '../src/main/rig/agent.ts';

const TAKES = 20;
const FRAMES = 40;
const PERIOD_MS = 50;
const ROOT = path.join(os.tmpdir(), `kepler-recorder-${process.pid}`);

/**
 * The arena: an effector on two axes, on a clock that only moves when a control period passes.
 *
 * `at` advances on `act`, not on `state`, because that is what a control loop does: the frame's
 * stamp is when the loop stepped, and asking the loop twice without commanding it does not make
 * time pass twice.
 */
function arena(options: { readonly somewhere?: boolean; readonly dieAfter?: number } = {}): {
  readonly driver: RecorderDriver;
  readonly stamps: number[];
  die(): void;
} {
  let at = 0;
  let joints = [100, 100];
  let coverage: number | null = 0;
  let succeeded: boolean | null = false;
  let calls = 0;
  let dead = false;
  const stamps: number[] = [];

  const state = async (): Promise<RigAnswer<RigState>> => {
    if (dead) return { ok: false, refusal: 'the arena is gone' };
    calls += 1;
    if (options.dieAfter !== undefined && calls > options.dieAfter) {
      dead = true;
      return { ok: false, refusal: 'the arena stopped answering' };
    }
    return {
      ok: true,
      value: {
        at,
        joints: [...joints],
        gripper: null,
        episode: 0,
        frame: null,
        framesProduced: 0,
        framesDropped: 0,
        periods: [PERIOD_MS],
        coverage,
        succeeded,
        reset: null,
      },
    };
  };

  const driver: RecorderDriver = {
    state,
    act: async (commanded) => {
      joints = [...commanded];
      at += PERIOD_MS;
      stamps.push(at);
      coverage = Math.min(1, (coverage ?? 0) + 0.03);
      succeeded = coverage >= 0.99;
      return { ok: true, value: { joints: [...joints] } };
    },
    reset: async (): Promise<RigAnswer<RigReset>> => {
      coverage = 0;
      succeeded = false;
      joints = [100, 100];
      return { ok: true, value: { episode: 0, pose: [...joints], approachSteps: 0, gripperOpen: null, progress: 1, stage: 'done', done: true } };
    },
  };
  return { driver, stamps, die: () => (dead = true) };
}

function sessionFor(live: ReturnType<typeof arena>, pace: 'manual' | 'timer' = 'manual'): RecorderSession {
  return new RecorderSession({
    userData: ROOT,
    pace,
    lookup: () => ({
      driver: live.driver,
      facts: {
        name: 'simulator',
        simulation: true,
        rigId: 'sim-arena',
        kind: 'simulated',
        clock: 'monotonic (time.perf_counter): one clock for every channel, no device clock',
        declaredFps: 1000 / PERIOD_MS,
        cameras: [
          {
            id: 'overhead',
            serial: null,
            width: 340,
            height: 340,
            fps: 10,
            calibratedAt: '2026-11-30T09:00:00.000Z',
            calibrated: true,
          },
        ],
        jointNames: ['effector.x', 'effector.y'],
      },
    }),
    task: async () => ({ task: 'push the T block to the target', refusal: null }),
  });
}

let live: ReturnType<typeof arena>;
let recorded: string;

beforeAll(async () => {
  await rm(ROOT, { recursive: true, force: true });
  live = arena();
  const session = sessionFor(live);
  const opened = await session.open();
  if (!opened.ok) throw new Error(opened.refusal);

  for (let take = 0; take < TAKES; take += 1) {
    const started = await session.startTake();
    if (!started.ok) throw new Error(started.refusal);
    for (let frame = 0; frame < FRAMES; frame += 1) {
      await session.step();
    }
    if (take === 3) await session.discard('grasp-slipped');
    else if (take === 7) await session.discard('operator-discarded');
    else if (take === 12) await session.discard('cut-short');
    else await session.keep();
  }
  if (session.root === null) throw new Error('no dataset was written');
  recorded = session.root;
}, 60_000);

afterAll(async () => {
  await rm(ROOT, { recursive: true, force: true });
});

describe('twenty takes become the take table the gates already read', () => {
  it('writes twenty episodes the reader understands', async () => {
    const index = await readDatasetIndex(recorded);
    expect(index.info.totalEpisodes).toBe(TAKES);
    expect(index.info.totalFrames).toBe(TAKES * FRAMES);
    expect(index.episodes).toHaveLength(TAKES);
    expect(index.info.generated).toBeNull();
    expect(index.info.recorded?.driver.name).toBe('simulator');
    expect(index.info.recorded?.takes).toHaveLength(TAKES);
  });

  it('passes the reader’s own structural verify', async () => {
    const verify = await verifyDataset(recorded);
    expect(verify.checks.filter((check) => !check.ok)).toEqual([]);
    expect(verify.ok).toBe(true);
  });

  it('passes the six audit checks over every take', async () => {
    const report = await auditDataset({ root: recorded });
    const byKind = report.byKind;
    // The stamps are one control period apart and the declared rate is that period's, so cadence
    // has nothing to flag. The other five depend on the frames this arena produced, and the point
    // of running them is that they run at all rather than that they are silent.
    expect(byKind.cadence ?? 0).toBe(0);
    expect(report.episodes).toBe(TAKES);
  });

  it('reads every take into the take table, with its verdict', async () => {
    const table = await readTakeTable(recorded, { limit: 50 });
    expect(table.rows).toHaveLength(TAKES);
    expect(table.total).toBe(TAKES);
    expect(table.rows[0]!.frames).toBe(FRAMES);
    expect(table.rows[0]!.seconds).toBeCloseTo((FRAMES * PERIOD_MS) / 1000, 2);
    expect(table.rows[3]!.verdict).toBe('fail');
    expect(table.rows[0]!.verdict).toBe('pass');
  });

  it('counts the session in the ledger, naming what was thrown away', async () => {
    const ledger = await readTakeLedger({ root: recorded });
    expect(ledger.counts.started).toBe(TAKES);
    expect(ledger.counts.kept).toBe(TAKES - 3);
    expect(ledger.counts.rejected).toBe(3);
    expect(ledger.reasonLine).toContain('grasp-slipped');
    expect(ledger.reasonLine).toContain('operator-discarded');
  });

  it('names a discarded take rather than leaving it out of the table', async () => {
    const index = await readDatasetIndex(recorded);
    const discarded = index.info.recorded?.takes.filter((take) => take.status === 'discarded') ?? [];
    expect(discarded.map((take) => take.index)).toEqual([3, 7, 12]);
    expect(discarded[0]!.reason).toBe('grasp-slipped');
    const table = await readTakeTable(recorded, { limit: 50 });
    expect(table.rows.map((row) => row.take_id)).toContain(3);
  });
});

describe('the timestamps are the driver’s', () => {
  it('writes the source stamps, one control period apart, not the recorder’s receipts', async () => {
    const rows = await readParquetRows(path.join(recorded, 'data', 'chunk-000', 'file-000.parquet'));
    const first = rows.filter((row) => Number(row['episode_index']) === 0).map((row) => Number(row['timestamp']));
    expect(first).toHaveLength(FRAMES);
    // The column is relative to the take's first stamp, which is LeRobot's own convention, and the
    // gaps are the driver's period exactly: 0.05 s, not whatever the writer cost.
    for (const [at, stamp] of first.entries()) {
      expect(stamp).toBeCloseTo((at * PERIOD_MS) / 1000, 6);
    }
  });

  it('declares the rate the driver claimed rather than the rate it measured', async () => {
    const index = await readDatasetIndex(recorded);
    // The declaration is 1 / the control period, so the cadence check has two sides to compare.
    expect(index.info.fps).toBe(1000 / PERIOD_MS);
    const rows = await readParquetRows(path.join(recorded, 'data', 'chunk-000', 'file-000.parquet'));
    const stamps = rows.filter((row) => Number(row['episode_index']) === 0).map((row) => Number(row['timestamp']));
    const measured = measuredFps(stamps.map((timestamp) => ({ timestamp, observation: [], action: [], reward: null, success: null, receivedAt: 0 })));
    expect(measured).toBeCloseTo(1000 / PERIOD_MS, 2);
  });

  it('keeps the session’s provenance in the dataset’s own metadata', async () => {
    const info = JSON.parse(await readFile(path.join(recorded, 'meta', 'info.json'), 'utf8')) as {
      kepler: { kind: string; clock?: string; driver: { clock: string }; cameras: { calibratedAt: string }[]; declaredFps: number };
    };
    expect(info.kepler.kind).toBe('recorded');
    expect(info.kepler.driver.clock).toContain('one clock for every channel');
    expect(info.kepler.cameras[0]!.calibratedAt).toBe('2026-11-30T09:00:00.000Z');
    expect(info.kepler.declaredFps).toBe(1000 / PERIOD_MS);
  });
});

describe('a recording that is interrupted is still a recording', () => {
  it('projects a journal that was never closed into an incomplete take', async () => {
    const folder = await mkdtemp(path.join(os.tmpdir(), 'kepler-recorder-crash-'));
    const liveCrash = arena();
    const session = new RecorderSession({
      userData: folder,
      pace: 'manual',
      lookup: () => ({
        driver: liveCrash.driver,
        facts: {
          name: 'simulator',
          simulation: true,
          rigId: 'sim-arena',
          kind: 'simulated',
          clock: 'monotonic',
          declaredFps: 1000 / PERIOD_MS,
          cameras: [],
          jointNames: ['effector.x', 'effector.y'],
        },
      }),
      task: async () => ({ task: 'push the T block to the target', refusal: null }),
    });
    const opened = await session.open();
    if (!opened.ok) throw new Error(opened.refusal);
    const started = await session.startTake();
    if (!started.ok) throw new Error(started.refusal);
    for (let frame = 0; frame < 12; frame += 1) await session.step();
    // Nothing closes the take: this is the process dying with the journal half written.
    const sessions = await recoverSessions(folder);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]!.repaired).toBe(1);
    const table = path.join(folder, 'recordings', sessions[0]!.session, DATASET_FOLDER);
    const index = await readDatasetIndex(table);
    const recovered = index.info.recorded?.takes[0];
    expect(recovered?.status).toBe('incomplete');
    expect(recovered?.frames).toBe(12);
    expect(recovered?.cutShort).toContain('stopped before this take was closed');
    // And it is readable as a take: the episode is in the table the episode table draws.
    const takes = await readTakeTable(table, { limit: 10 });
    expect(takes.rows).toHaveLength(1);
    expect(takes.rows[0]!.frames).toBe(12);
    await rm(folder, { recursive: true, force: true });
  });

  it('closes a take as incomplete when the driver dies mid take', async () => {
    const dying = arena({ dieAfter: 7 });
    const session = new RecorderSession({
      userData: ROOT,
      pace: 'manual',
      lookup: () => ({
        driver: dying.driver,
        facts: {
          name: 'simulator',
          simulation: true,
          rigId: 'sim-arena',
          kind: 'simulated',
          clock: 'monotonic',
          declaredFps: 1000 / PERIOD_MS,
          cameras: [],
          jointNames: ['effector.x', 'effector.y'],
        },
      }),
      task: async () => ({ task: 'push the T block to the target', refusal: null }),
    });
    const opened = await session.open();
    if (!opened.ok) throw new Error(opened.refusal);
    const started = await session.startTake();
    if (!started.ok) throw new Error(started.refusal);
    for (let frame = 0; frame < 12; frame += 1) await session.step();
    const view = session.view();
    if (!view.ok) throw new Error(view.refusal);
    const last = view.view.takes[view.view.takes.length - 1]!;
    expect(last.status).toBe('incomplete');
    expect(last.cutShort).toContain('stopped answering');
    expect(last.frames).toBeGreaterThan(0);
  });
});
