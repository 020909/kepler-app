// @vitest-environment node
/**
 * The rig interface, exercised without python.
 *
 * The point of the interface is that a driver for a real arm drops in behind it, so the tests drive
 * the protocol itself: a scripted child answers, refuses, and goes silent, and every one of those
 * has to come back as a value or as a sentence a surface can print. Nothing here needs an
 * environment, and that is deliberate: a test that needs `gym_pusht` installed is a test that
 * cannot run on a colleague's machine.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LineRig, type Rig, type RigTransport } from '../src/main/rig/agent.ts';
import { RigSession } from '../src/main/rig/session.ts';
import { readRigFiles } from '../src/main/rig/index.ts';
import type { RigDevice } from '../src/shared/rig.ts';

/** A child that answers from a script, records what it was asked, and can be made to fail. */
function scripted(answers: Record<string, (fields: Record<string, unknown>) => Record<string, unknown> | null>): {
  transport: RigTransport;
  sent: string[];
  die(reason: string): void;
} {
  const sent: string[] = [];
  const lines = new Set<(line: string) => void>();
  const exits = new Set<(reason: string) => void>();
  const transport: RigTransport = {
    ready: Promise.resolve(),
    write(line) {
      sent.push(line);
      const command = JSON.parse(line) as { id: number; op: string } & Record<string, unknown>;
      const answer = answers[command.op];
      if (answer === undefined) {
        queueMicrotask(() => {
          for (const listener of lines) {
            listener(JSON.stringify({ id: command.id, kind: 'refused', reason: `no script for ${command.op}` }));
          }
        });
        return;
      }
      const value = answer(command);
      if (value === null) return;
      queueMicrotask(() => {
        for (const listener of lines) listener(JSON.stringify(value));
      });
    },
    onLine(listener) {
      lines.add(listener);
      return () => lines.delete(listener);
    },
    onExit(listener) {
      exits.add(listener);
      return () => exits.delete(listener);
    },
    stop() {
      lines.clear();
    },
  };
  return {
    transport,
    sent,
    die: (reason: string) => {
      for (const listener of exits) listener(reason);
    },
  };
}

const DEVICE: RigDevice = {
  serials: { arm: 'FX-2211-0042', leader: null, gripper: null },
  firmware: [{ part: 'servo bus', version: '2.4.1' }],
  jointZeroOffsets: [0.0, 0.0],
  encoderResolution: 4096,
  gearRatios: [1, 1],
  declaredLimits: [{ joint: 'effector.x', declared: [0, 512], observed: [4, 508] }],
  cameras: [
    {
      id: 'overhead',
      serial: null,
      width: 340,
      height: 340,
      fps: 10,
      exposureMs: null,
      intrinsics: { fx: 0.664, fy: 0.664, cx: 170, cy: 170, width: 340, height: 340, distortion: [] },
      intrinsicsAt: '2026-11-26T00:00:00.000Z',
      extrinsic: null,
    },
  ],
  controlLoopPeriodMs: 50.2,
  controlLoopTailMs: 61.0,
  clockDomain: 'monotonic',
  realtimePosture: 'not real time',
  kernel: 'Darwin 25.0.0',
};

function simulatorTransport(): ReturnType<typeof scripted> {
  return scripted({
    connect: (fields) => ({
      id: Number(fields['id']),
      kind: 'connected',
      simulation: true,
      capabilities: { joints: 2, gripper: false, cameras: ['overhead'], reset: true, capture: true, sendAction: true, simulation: true },
      device: DEVICE,
    }),
    record: (fields) => ({ id: Number(fields['id']), kind: 'record', device: DEVICE, simulation: true }),
    capabilities: (fields) => ({ id: Number(fields['id']), kind: 'capabilities', joints: 2, gripper: false, cameras: ['overhead'], reset: true, capture: true, sendAction: true, simulation: true }),
    state: (fields) => ({
      id: Number(fields['id']),
      kind: 'state',
      at: 125.5,
      joints: [300.1, 299.9],
      gripper: null,
      episode: 2,
      frame: null,
      framesProduced: 7,
      framesDropped: 1,
      periods: [50.1, 50.3],
    }),
    act: (fields) => ({ id: Number(fields['id']), kind: 'acted', accepted: true, action: fields['action'] }),
    reset: (fields) => ({ id: Number(fields['id']), kind: 'reset', episode: 3, pose: [256, 256], approachSteps: 11, gripperOpen: null }),
    capture: (fields) => ({
      id: Number(fields['id']),
      kind: 'captured',
      dir: String(fields['dir']),
      count: Number(fields['frames']),
      first: '/tmp/a-1.png',
      last: '/tmp/a-2.png',
      fps: 10,
      width: 340,
      height: 340,
    }),
    camera: (fields) => ({ id: Number(fields['id']), kind: 'frame', index: 4, path: `${String(fields['dir'])}/overhead-000004.png` }),
    close: (fields) => ({ id: Number(fields['id']), kind: 'closed' }),
  });
}

describe('the six calls', () => {
  it('answers every call with a value, and says whether an arm or the simulator answered', async () => {
    const { transport, sent } = simulatorTransport();
    const rig = new LineRig(transport, { name: 'simulator', simulation: true });
    const connected = await rig.connect();
    expect(connected.ok).toBe(true);
    if (!connected.ok) return;
    expect(connected.value.simulation).toBe(true);
    expect(connected.value.device.serials.arm).toBe('FX-2211-0042');
    expect(connected.value.capabilities.joints).toBe(2);

    const state = await rig.state();
    expect(state.ok).toBe(true);
    if (state.ok) {
      expect(state.value.joints).toEqual([300.1, 299.9]);
      expect(state.value.gripper).toBeNull();
      expect(state.value.framesProduced).toBe(7);
    }

    const acted = await rig.act({ joints: [310, 300] });
    expect(acted.ok && acted.value.joints).toEqual([310, 300]);
    const reset = await rig.reset();
    expect(reset.ok && reset.value.approachSteps).toBe(11);
    const capture = await rig.capture('/tmp/take-1', 6);
    expect(capture.ok && capture.value.count).toBe(6);
    const frame = await rig.frame('/tmp/take-1');
    expect(frame.ok && frame.value.path).toBe('/tmp/take-1/overhead-000004.png');

    // Each call is one line on the child's stdin, in the order it was made.
    expect(sent.map((line) => (JSON.parse(line) as { op: string }).op)).toEqual([
      'connect',
      'state',
      'act',
      'reset',
      'capture',
      'camera',
    ]);
  });

  it('turns a refusal into a sentence rather than a value', async () => {
    const rig = new LineRig(
      scripted({ connect: (fields) => ({ id: Number(fields['id']), kind: 'refused', reason: 'gym-pusht is not installed' }) })
        .transport,
      { name: 'simulator', simulation: true },
    );
    const connected = await rig.connect();
    expect(connected.ok).toBe(false);
    if (!connected.ok) expect(connected.refusal).toBe('gym-pusht is not installed');
  });

  it('refuses a call that is never answered instead of hanging the surface', async () => {
    const rig = new LineRig(scripted({ state: () => null }).transport, {
      name: 'simulator',
      simulation: true,
      timeoutMs: 40,
    });
    const state = await rig.state();
    expect(state.ok).toBe(false);
    if (!state.ok) expect(state.refusal).toContain('did not answer state within');
  });

  it('answers a call that arrives after the child has died with why it died', async () => {
    const { transport, die } = simulatorTransport();
    const rig = new LineRig(transport, { name: 'simulator', simulation: true });
    die('the rig process exited (1): ImportError: gym_pusht');
    const state = await rig.state();
    expect(state.ok).toBe(false);
    if (!state.ok) expect(state.refusal).toContain('ImportError');
  });

  it('names the refusal the child printed before it exited, not the exit code (K30)', async () => {
    const lines = new Set<(line: string) => void>();
    const exits = new Set<(reason: string) => void>();
    const transport: RigTransport = {
      ready: Promise.resolve(),
      write() {},
      onLine: (listener) => {
        lines.add(listener);
        return () => lines.delete(listener);
      },
      onExit: (listener) => {
        exits.add(listener);
        return () => exits.delete(listener);
      },
      stop() {},
    };
    const rig = new LineRig(transport, { name: 'simulator', simulation: true });
    for (const listener of lines) listener(JSON.stringify({ kind: 'refused', reason: 'gym-pusht is not installed in .venv' }));
    for (const listener of exits) listener('the rig process exited (2)');
    const connected = await rig.connect();
    expect(connected.ok).toBe(false);
    if (!connected.ok) expect(connected.refusal).toBe('gym-pusht is not installed in .venv');
  });

  it('closes: the child is asked to close and nothing is written after that', async () => {
    const { transport, sent } = simulatorTransport();
    const rig = new LineRig(transport, { name: 'simulator', simulation: true });
    await rig.connect();
    await rig.close();
    const before = sent.length;
    const after = await rig.capture('/tmp/x', 2);
    expect(after.ok).toBe(false);
    expect(sent.length).toBe(before);
  });
});

describe('the session', () => {
  let workspace: string;

  beforeEach(async () => {
    workspace = await mkdtemp(path.join(tmpdir(), 'kepler-rig-session-'));
  });

  afterEach(async () => {
    await rm(workspace, { recursive: true, force: true });
  });

  function sessionWith(device: RigDevice, options: { readonly untimedFirst?: boolean } = {}): RigSession {
    let records = 0;
    const rig: Rig = {
      name: 'simulator',
      simulation: true,
      connect: async () => ({
        ok: true,
        value: {
          capabilities: { joints: 2, gripper: false, cameras: ['overhead'], reset: true, capture: true, sendAction: true, simulation: true },
          device,
          simulation: true,
        },
      }),
      capabilities: async () => ({ ok: true, value: { joints: 2, gripper: false, cameras: ['overhead'], reset: true, capture: true, sendAction: true, simulation: true } }),
      record: async () => {
        records += 1;
        const untimed = options.untimedFirst === true && records === 1;
        return { ok: true, value: untimed ? { ...device, controlLoopPeriodMs: null, controlLoopTailMs: null } : device };
      },
      state: async () => ({ ok: false, refusal: 'unused here' }),
      act: async () => ({ ok: false, refusal: 'unused here' }),
      reset: async () => ({ ok: false, refusal: 'unused here' }),
      capture: async () => ({ ok: false, refusal: 'unused here' }),
      frame: async () => ({ ok: false, refusal: 'unused here' }),
      close: async () => undefined,
    };
    return new RigSession({
      userData: workspace,
      open: async () => ({ ok: true, value: rig }),
      now: () => new Date('2026-11-26T00:00:00.000Z'),
    });
  }

  it('writes the record at connect, then compares the next connect against it', async () => {
    const first = await sessionWith(DEVICE).connect();
    expect(first.ok).toBe(true);
    expect(first.record?.kind).toBe('simulated');
    expect(first.record?.device.serials.arm).toBe('FX-2211-0042');
    expect(first.previous).toBeNull();
    expect(first.drift).toEqual([]);

    const moved: RigDevice = { ...DEVICE, controlLoopPeriodMs: 66.3, controlLoopTailMs: 120.0 };
    const second = await sessionWith(moved).connect();
    expect(second.previous?.device.controlLoopPeriodMs).toBe(50.2);
    expect(second.drift.map((difference) => difference.field)).toEqual(['controlLoop']);
    expect(second.drift[0].right).toBe('66.30');
  });

  it('records a run against the connected rig, and refuses nothing when no rig is connected', async () => {
    const session = sessionWith(DEVICE);
    await session.connect();
    const forRun = await session.record('413');
    expect(forRun.attemptId).toBe('413');
    expect(forRun.device.serials.arm).toBe('FX-2211-0042');
    const files = await readRigFiles(workspace);
    expect(files.map(([name]) => name).sort()).toEqual(['413.json', `rig-${forRun.rigId}.json`].sort());
  });

  it('answers a call with no connection by saying so', async () => {
    const session = new RigSession({ userData: workspace, open: async () => ({ ok: false, refusal: 'no interpreter' }) });
    const connected = await session.connect();
    expect(connected.ok).toBe(false);
    expect(connected.refusal).toBe('no interpreter');
    const state = await session.state();
    expect(state.ok).toBe(false);
    if (!state.ok) expect(state.refusal).toBe('no rig is connected');
  });
});

describe('a rig that has just started', () => {
  it('is asked again for its loop period rather than recording that nothing was timed', async () => {
    const workspace = await mkdtemp(path.join(tmpdir(), 'kepler-rig-start-'));
    try {
      const rig: Rig = {
        name: 'simulator',
        simulation: true,
        connect: async () => ({
          ok: true,
          value: {
            capabilities: { joints: 2, gripper: false, cameras: ['overhead'], reset: true, capture: true, sendAction: true, simulation: true },
            device: { ...DEVICE, controlLoopPeriodMs: null, controlLoopTailMs: null },
            simulation: true,
          },
        }),
        capabilities: async () => ({ ok: false, refusal: 'unused' }),
        record: async () => ({ ok: true, value: DEVICE }),
        state: async () => ({ ok: false, refusal: 'unused' }),
        act: async () => ({ ok: false, refusal: 'unused' }),
        reset: async () => ({ ok: false, refusal: 'unused' }),
        capture: async () => ({ ok: false, refusal: 'unused' }),
        frame: async () => ({ ok: false, refusal: 'unused' }),
        close: async () => undefined,
      };
      const session = new RigSession({ userData: workspace, open: async () => ({ ok: true, value: rig }) });
      const connected = await session.connect();
      expect(connected.record?.device.controlLoopPeriodMs).toBe(50.2);
      expect(connected.record?.device.controlLoopTailMs).toBe(61.0);
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  });
});
