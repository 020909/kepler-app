// @vitest-environment node
/**
 * The recorder, without a disk and without a driver.
 *
 * Three things here are the whole point of the lane, and each one is a rule that is easy to break by
 * accident rather than by decision: the frame's stamp is the source's (`receivedAt` is the
 * recorder's, and it is a different number), a stamp that goes backwards is counted rather than
 * reordered, and a discarded take is a row that names itself rather than an absence.
 */
import { describe, expect, it } from 'vitest';
import {
  discardLine,
  Recorder,
  recorderFrom,
  takeLine,
  totalsLine,
  viewOf,
  type CameraProvenance,
  type RecordingProvenance,
} from '../src/shared/recorder.ts';

const CAMERA: CameraProvenance = {
  id: 'overhead',
  serial: null,
  width: 340,
  height: 340,
  fps: 10,
  calibratedAt: '2026-11-30T09:00:00.000Z',
  calibrated: true,
};

function provenance(): RecordingProvenance {
  return {
    kind: 'recorded',
    recorder: { name: 'kepler/record', version: 1 },
    session: 'session-1',
    startedAt: '2026-11-30T09:00:00.000Z',
    task: 'push the T block to the target',
    driver: {
      name: 'simulator',
      simulation: true,
      rigId: 'sim-test',
      kind: 'simulated',
      clock: 'monotonic (time.perf_counter): one clock for every channel',
    },
    cameras: [CAMERA],
    jointNames: ['effector.x', 'effector.y'],
    declaredFps: 20,
    state: 'the joints at this frame and the action commanded at it',
  };
}

/** A recorder whose own clock runs ten times faster than the frame rate it is handed. */
function slowWriter(): { recorder: Recorder; ticks: () => number } {
  let clock = 0;
  const recorder = new Recorder(provenance(), {
    now: () => {
      clock += 50;
      return clock;
    },
  });
  return { recorder, ticks: () => clock };
}

function frame(timestamp: number, extra: Partial<{ success: boolean | null; reward: number | null }> = {}) {
  return {
    timestamp,
    observation: [1, 2],
    action: [1.5, 2.5],
    reward: extra.reward ?? null,
    success: extra.success === undefined ? null : extra.success,
  };
}

describe('the recorder clock is not the source clock', () => {
  it('keeps the driver stamp and records the receipt time beside it', () => {
    const { recorder } = slowWriter();
    recorder.start('2026-11-30T09:00:00.000Z');
    // The driver's stamps are one thirtieth of a second apart, whatever the writer costs.
    for (const at of [0, 1 / 30, 2 / 30]) {
      expect(recorder.addFrame(frame(at)).ok).toBe(true);
    }
    const take = recorder.keep('2026-11-30T09:00:01.000Z');
    expect(take).not.toBeNull();
    const stamps = take!.frames.map((landed) => landed.timestamp);
    expect(stamps).toEqual([0, 1 / 30, 2 / 30]);
    // The receipt times are the recorder's own, and they are fifty milliseconds apart: a sink that
    // stamped frames with these would have written a take at 20 Hz that the driver ran at 30.
    const received = take!.frames.map((landed) => landed.receivedAt);
    expect(received[1]! - received[0]!).toBeCloseTo(0.05, 6);
    expect(received[2]! - received[1]!).toBeCloseTo(0.05, 6);
  });

  it('says the duration in source seconds, not in receipt seconds', () => {
    const { recorder } = slowWriter();
    recorder.start('2026-11-30T09:00:00.000Z');
    recorder.addFrame(frame(4.0));
    recorder.addFrame(frame(5.5));
    const take = recorder.keep('2026-11-30T09:00:09.000Z');
    expect(take!.row.seconds).toBeCloseTo(1.5, 6);
    expect(take!.row.firstStamp).toBe(4.0);
    expect(take!.row.lastStamp).toBe(5.5);
  });
});

describe('a frame the sink cannot place is counted, never fixed', () => {
  it('refuses a stamp that goes backwards and counts the drop', () => {
    const { recorder } = slowWriter();
    recorder.start('2026-11-30T09:00:00.000Z');
    recorder.addFrame(frame(1.0));
    const refused = recorder.addFrame(frame(0.8));
    expect(refused.ok).toBe(false);
    if (refused.ok) throw new Error('unreachable');
    expect(refused.refusal.code).toBe('stamp');
    expect(refused.refusal.sentence).toContain('went backwards');
    const take = recorder.keep('2026-11-30T09:00:01.000Z');
    expect(take!.row.frames).toBe(1);
    expect(take!.row.dropped).toBe(1);
    expect(take!.frames.map((landed) => landed.timestamp)).toEqual([1.0]);
  });

  it('refuses a frame whose columns disagree with the take', () => {
    const { recorder } = slowWriter();
    recorder.start('2026-11-30T09:00:00.000Z');
    recorder.addFrame(frame(0));
    const refused = recorder.addFrame({ ...frame(0.05), observation: [1, 2, 3] });
    expect(refused.ok).toBe(false);
    if (refused.ok) throw new Error('unreachable');
    expect(refused.refusal.code).toBe('shape');
  });

  it('refuses a frame that belongs to no take', () => {
    const { recorder } = slowWriter();
    const refused = recorder.addFrame(frame(0));
    expect(refused.ok).toBe(false);
    if (refused.ok) throw new Error('unreachable');
    expect(refused.refusal.code).toBe('not-recording');
  });
});

describe('success is three valued', () => {
  it('separates "the predicate fired", "it did not" and "nobody reported one"', () => {
    const { recorder } = slowWriter();
    recorder.start('2026-11-30T09:00:00.000Z');
    recorder.addFrame(frame(0, { success: false }));
    recorder.addFrame(frame(0.05, { success: true }));
    const fired = recorder.keep('2026-11-30T09:00:01.000Z');
    expect(fired!.row.successFired).toBe(true);
    expect(fired!.row.successReported).toBe(true);

    recorder.start('2026-11-30T09:00:02.000Z');
    recorder.addFrame(frame(1));
    const unmeasured = recorder.keep('2026-11-30T09:00:03.000Z');
    expect(unmeasured!.row.successReported).toBe(false);
    expect(takeLine({
      index: unmeasured!.row.index,
      frames: 1,
      seconds: 0,
      success: null,
      dropped: 0,
    })).toContain('success not recorded');
  });
});

describe('what a session says about itself', () => {
  it('names a discarded take rather than dropping it', () => {
    const { recorder } = slowWriter();
    for (const [at, ending] of [
      ['2026-11-30T09:00:00.000Z', 'keep'],
      ['2026-11-30T09:00:01.000Z', 'discard'],
      ['2026-11-30T09:00:02.000Z', 'discard'],
      ['2026-11-30T09:00:03.000Z', 'keep'],
    ] as const) {
      recorder.start(at);
      recorder.addFrame(frame(0));
      recorder.addFrame(frame(0.05));
      if (ending === 'keep') recorder.keep(at);
      else recorder.discard('grasp-slipped', at);
    }
    const rows = recorder.takes.map((take) => take.row);
    expect(rows.map((row) => row.status)).toEqual(['kept', 'discarded', 'discarded', 'kept']);
    expect(totalsLine(rows)).toBe('4 takes \u00b7 2 kept \u00b7 2 discarded');
    expect(discardLine(rows)).toBe('2 grasp-slipped');
  });

  it('closes an interrupted take as incomplete and says what cut it', () => {
    const { recorder } = slowWriter();
    recorder.start('2026-11-30T09:00:00.000Z');
    recorder.addFrame(frame(0));
    const cut = recorder.interrupt('the driver stopped answering', '2026-11-30T09:00:02.000Z');
    expect(cut!.row.status).toBe('incomplete');
    expect(cut!.row.cutShort).toBe('the driver stopped answering');
    expect(totalsLine([cut!.row])).toContain('1 incomplete');
  });

  it('rebuilds a recorder over takes a session folder already holds', () => {
    const { recorder } = slowWriter();
    recorder.start('2026-11-30T09:00:00.000Z');
    recorder.addFrame(frame(0));
    recorder.keep('2026-11-30T09:00:01.000Z');
    const rebuilt = recorderFrom(provenance(), recorder.takes);
    expect(rebuilt.takes).toHaveLength(1);
    const next = rebuilt.start('2026-11-30T09:00:02.000Z');
    expect(next.ok && next.index).toBe(1);
  });

  it('carries the provenance taken at the start, calibration and clock included', () => {
    const { recorder } = slowWriter();
    const view = viewOf(recorder, '/tmp/session/dataset', true);
    expect(view.task).toBe('push the T block to the target');
    expect(recorder.provenance.cameras[0]!.calibratedAt).toBe('2026-11-30T09:00:00.000Z');
    expect(recorder.provenance.driver.clock).toContain('time.perf_counter');
    expect(recorder.provenance.declaredFps).toBe(20);
    expect(view.totals).toBe('no take recorded yet');
  });
});
