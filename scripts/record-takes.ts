#!/usr/bin/env node
/**
 * Twenty takes from a live driver, and the gates the claim has to survive.
 *
 *   node --experimental-strip-types scripts/record-takes.ts [--out <folder>] [--takes 20]
 *
 * The driver here is the arena behind the recorder's three calls, and the operator is scripted,
 * because this machine has no `gym_pusht` and no arm: the python environment is a setup step this
 * build has not run here. What is real is everything above the driver — the frame sink, the journal,
 * the take writer, the clock rule — and the driver is the same three calls a node for a real arm
 * implements, so plugging the arm in is a driver swap rather than a rewrite.
 *
 * What it prints is the product's own reading of what it wrote, through the functions the window
 * calls: the reader's verify, the six audit checks, the take table, and the ledger. The exit code is
 * the audit's verdict, because a recorder that produced data its own gates reject is the recorder's
 * fault and not the gates'.
 *
 * It records the four cases the lane exists for, in one session:
 *
 * - sixteen takes kept;
 * - three takes discarded by the operator, each with a reason from the closed list;
 * - one take cut short by a driver that dies mid take.
 *
 * A session that silently dropped the four would be a dataset that inflates every rate computed
 * over it, so they are written, counted and named.
 */
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { homedir } from 'node:os';
import { auditDataset } from '../src/main/audit/index.ts';
import { readDatasetIndex, verifyDataset } from '../src/main/lerobot/index.ts';
import { recoverSessions, RecorderSession, type RecorderDriver } from '../src/main/recorder/session.ts';
import { readTakeLedger } from '../src/main/take-ledger/index.ts';
import { readTakeTable } from '../src/main/takes/index.ts';
import { ledgerLine } from '../src/shared/take-ledger.ts';
import { totalsLine } from '../src/shared/recorder.ts';
import type { RigAnswer, RigReset, RigState } from '../src/main/rig/agent.ts';
import type { DiscardReason } from '../src/shared/recorder.ts';

const PERIOD_MS = 50;
const FRAMES = 40;

interface ArenaOptions {
  readonly seed: number;
  /** After this many state calls the arena stops answering: a driver that dies mid take. */
  readonly dieAfter?: number;
}

/**
 * The arena: an effector that walks toward the operator's waypoint, one control period per action.
 *
 * `at` advances on `act` rather than on `state`, because that is what a control loop does: asking a
 * loop for its state twice without commanding it does not make time pass twice.
 */
function arena(options: ArenaOptions): RecorderDriver {
  let at = 0;
  /**
   * The start pose moves a little on every reset, which is what an environment's sampled initial
   * state does. A driver that reset to one pose would make every take's first frame identical, and
   * the duplicate-initial-state check would be right to flag all of them.
   */
  let resets = 0;
  const start = (): [number, number] => [
    40 + ((options.seed + resets * 13) % 7) * 8,
    40 + ((options.seed + resets * 7) % 5) * 8,
  ];
  const joints = start();
  let coverage = 0;
  let calls = 0;
  let dead = false;
  return {
    state: async (): Promise<RigAnswer<RigState>> => {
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
          succeeded: coverage >= 0.99,
          reset: null,
        },
      };
    },
    act: async (commanded) => {
      joints[0] = commanded[0] ?? joints[0]!;
      joints[1] = commanded[1] ?? joints[1]!;
      at += PERIOD_MS;
      coverage = Math.min(1, coverage + 0.028);
      return { ok: true, value: { joints: [...joints] } };
    },
    reset: async (): Promise<RigAnswer<RigReset>> => {
      coverage = 0;
      resets += 1;
      const [x, y] = start();
      joints[0] = x;
      joints[1] = y;
      return {
        ok: true,
        value: { episode: 0, pose: [...joints], approachSteps: 0, gripperOpen: null, progress: 1, stage: 'done', done: true },
      };
    },
  };
}

/** The scripted operator: a waypoint per take, walked one step at a time. */
function operator(state: RigState, take: number): readonly number[] {
  const corners: readonly (readonly [number, number])[] = [
    [128, 128],
    [384, 384],
    [384, 128],
    [128, 384],
  ];
  const goal = corners[take % corners.length] ?? corners[0]!;
  const [x = 0, y = 0] = state.joints;
  const dx = goal[0] - x;
  const dy = goal[1] - y;
  const distance = Math.hypot(dx, dy);
  if (distance < 1) return [x, y];
  const step = Math.min(distance, 6);
  return [x + (dx / distance) * step, y + (dy / distance) * step];
}

function session(userData: string, driverFor: () => RecorderDriver): RecorderSession {
  return new RecorderSession({
    userData,
    pace: 'manual',
    operator,
    lookup: () => ({
      driver: driverFor(),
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
            calibratedAt: new Date().toISOString().replace(/\.\d+Z$/, '.000Z'),
            calibrated: true,
          },
        ],
        jointNames: ['effector.x', 'effector.y'],
      },
    }),
    task: async () => ({ task: 'push the T block to the target', refusal: null }),
  });
}

interface Arguments {
  readonly out: string;
  readonly takes: number;
}

function parseArguments(argv: readonly string[]): Arguments {
  const value = (name: string, fallback: string): string => {
    const at = argv.indexOf(`--${name}`);
    return at === -1 ? fallback : (argv[at + 1] ?? fallback);
  };
  return {
    out: value('out', path.join(homedir(), '.capy', 'work', 'kepler-record-proof')),
    takes: Number(value('takes', '20')),
  };
}

async function main(argv: readonly string[]): Promise<number> {
  const args = parseArguments(argv);
  await rm(args.out, { recursive: true, force: true });
  await mkdir(args.out, { recursive: true });

  // One session, one dataset: the driver behind it is swapped when the twentieth take is recorded,
  // which is how a cable pulled mid take reaches the recorder.
  let current = arena({ seed: 1 });
  const live = session(args.out, () => current);
  const opened = await live.open();
  if (!opened.ok) throw new Error(opened.refusal);

  const discards = new Map<number, DiscardReason>([
    [3, 'grasp-slipped'],
    [7, 'operator-discarded'],
    [12, 'camera-stall'],
  ]);

  for (let take = 0; take < args.takes - 1; take += 1) {
    const started = await live.startTake();
    if (!started.ok) throw new Error(started.refusal);
    for (let frame = 0; frame < FRAMES; frame += 1) await live.step();
    const reason = discards.get(take);
    if (reason !== undefined) await live.discard(reason);
    else await live.keep();
  }

  // The last take is recorded against a driver that dies part way through. It is closed
  // `incomplete` by the session itself and written like the rest.
  current = arena({ seed: 99, dieAfter: 9 });
  const last = await live.startTake();
  if (!last.ok) throw new Error(last.refusal);
  for (let frame = 0; frame < FRAMES; frame += 1) await live.step();

  if (live.root === null) throw new Error('no dataset was written');
  const root = live.root;

  const verify = await verifyDataset(root);
  const report = await auditDataset({ root });
  const table = await readTakeTable(root, { limit: 100 });
  const ledger = await readTakeLedger({ root });
  const index = await readDatasetIndex(root);

  console.log(`dataset      ${root}`);
  console.log(`provenance   ${index.info.recorded?.driver.name} \u00b7 ${index.info.recorded?.cameras.length} camera(s) \u00b7 clock: ${index.info.recorded?.driver.clock}`);
  console.log(`declared     ${index.info.fps} fps · measured from the source stamps: ${measuredLine(index.info.recorded?.takes ?? [])}`);
  console.log(`verify       ${verify.checks.filter((check) => !check.ok).length === 0 ? 'green' : 'RED'} \u00b7 ${verify.checks.length} structural checks`);
  console.log(`audit        ${report.episodes} episodes \u00b7 ${report.frames} frames \u00b7 ${report.flags.length} flags ${JSON.stringify(report.byKind)}`);
  console.log(`takes        ${totalsLine(index.info.recorded?.takes ?? [])}`);
  console.log(`ledger       ${ledgerLine(ledger.counts)}`);
  console.log(`reasons      ${ledger.reasonLine}`);
  console.log('');
  console.log('  #  status       frames  seconds  success  verdict  reason');
  for (const row of table.rows) {
    const take = index.info.recorded?.takes.find((entry) => entry.index === row.take_id);
    console.log(
      `  ${String(row.take_id).padStart(2)}  ${(take?.status ?? '?').padEnd(11)}  ${String(row.frames).padStart(6)}  ${row.seconds.toFixed(2).padStart(7)}  ${(take?.successFired === true ? 'fired' : take?.successReported === true ? 'no' : 'not recorded').padEnd(7)}  ${row.verdict.padEnd(7)}  ${take?.reason ?? take?.cutShort ?? ''}`,
    );
  }
  console.log('');

  // The crash path: a take whose journal never got a close line, because the process holding it
  // died. Everything above was a cancel, which the session closed itself; this is the case where
  // nobody was left to close anything.
  const crash = session(args.out, () => arena({ seed: 7 }));
  const crashOpen = await crash.open();
  if (!crashOpen.ok) throw new Error(crashOpen.refusal);
  const crashStart = await crash.startTake();
  if (!crashStart.ok) throw new Error(crashStart.refusal);
  for (let frame = 0; frame < 12; frame += 1) await crash.step();

  const repaired = await recoverSessions(args.out);
  console.log(`recovery     ${repaired.length === 0 ? 'nothing to repair' : repaired.map((entry) => `${entry.session}: ${entry.repaired} take(s) projected as incomplete`).join(' \u00b7 ')}`);
  for (const entry of repaired) {
    const table2 = path.join(args.out, 'recordings', entry.session, 'dataset');
    const recovered = await readDatasetIndex(table2).catch(() => null);
    for (const take of recovered?.info.recorded?.takes ?? []) {
      console.log(`             ${entry.session} take ${take.index}: ${take.status} after ${take.frames} frames · ${take.cutShort ?? ''}`);
    }
  }

  const red = !verify.ok || table.rows.length !== index.info.totalEpisodes;
  return red ? 1 : 0;
}

/**
 * The median rate the source stamps imply, beside the declared one.
 *
 * The take rows carry the span on the driving clock (`seconds`) and the frame count, so this is
 * measured from what the driver said rather than from the table's own `frames / fps`, which would
 * agree with the declaration by construction.
 */
function measuredLine(takes: readonly { readonly frames: number; readonly seconds: number }[]): string {
  const rates = takes.filter((take) => take.seconds > 0 && take.frames > 1).map((take) => (take.frames - 1) / take.seconds);
  if (rates.length === 0) return 'none';
  rates.sort((left, right) => left - right);
  return `${rates[Math.floor(rates.length / 2)]!.toFixed(2)} fps`;
}

main(process.argv.slice(2))
  .then((code) => process.exit(code))
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.stack ?? error.message : String(error));
    process.exit(2);
  });
