// @vitest-environment node
/**
 * The Inspect door's episode facts.
 *
 * The station's whole promise is that a dropped frame is a hole and a late frame is a late step. This
 * test feeds rows with one missing index and one long arrival step through the same function the door
 * uses and checks both survive: the numbers the station draws are the file's, not a consecutive range.
 */
import { describe, expect, it } from 'vitest';
import { inspectFromRows, type InspectRow } from '../src/main/inspect/episode.ts';

function row(frame: number, index: number, timestamp: number): InspectRow {
  return { episode: 2, frame, index, timestamp };
}

describe('inspectFromRows', () => {
  it('keeps a dropped frame as a hole and a late arrival as a long step', () => {
    const answer = inspectFromRows(
      [row(0, 200, 0), row(1, 201, 0.1), row(4, 204, 0.4), row(5, 205, 0.5)],
      100,
      10,
    );
    expect(answer.indices).toEqual([0, 1, 4, 5]);
    expect(answer.arrivalsMs).toEqual([0, 100, 400, 500]);
    expect(answer.arrivals.medianMs).toBe(100);
    expect(answer.arrivals.late).toBe(1);
    expect(answer.frames).toBe(100);
    expect(answer.frameIndex).toEqual({ from: 0, to: 5 });
    expect(answer.index).toEqual({ from: 200, to: 205 });
  });

  it('falls back to the global row index only when the file records no frame_index', () => {
    const noFrames: InspectRow[] = [
      { episode: 2, frame: null, index: 40, timestamp: 0 },
      { episode: 2, frame: null, index: 41, timestamp: 0.1 },
    ];
    const answer = inspectFromRows(noFrames, 2, 10);
    expect(answer.indices).toEqual([40, 41]);
    expect(answer.frameIndex).toBeNull();
  });

  it('has no arrival claim for a single recorded frame', () => {
    const answer = inspectFromRows([row(0, 0, 0)], 1, 10);
    expect(answer.arrivals.medianMs).toBeNull();
    expect(answer.arrivals.p95Ms).toBeNull();
    expect(answer.arrivals.late).toBe(0);
  });
});
