/**
 * The simultaneity contract: does the playhead have a basis, or is it a hope.
 *
 * Every viewer in this field draws one playhead over several streams — a camera, joint telemetry, an
 * action trace — and none of them establishes that those streams happened at the same instant. A
 * LeRobot export is the honest example: the video is an mp4 with a frame rate and no per-frame
 * timestamps, and the telemetry is a parquet column with a timestamp per row. The only thing that joins
 * them is a **shared row index**, so drawing them under one playhead assumes a simultaneity nobody
 * measured.
 *
 * This module states which of three things is true, per stream and for the whole episode, and the badge
 * it produces is the sentence a surface prints once at the top rather than a footnote:
 *
 * - `measured` — both streams carry capture stamps in one clock domain, and the worst difference is a
 *   number in milliseconds;
 * - `assumed` — the streams are colocated by a shared index and nothing established their simultaneity;
 * - `unknown` — the data does not carry even a shared index, so nothing can be said.
 *
 * The rule that makes it worth building: `assumed` is never rendered as if it were measured, and the
 * amber badge says the words rather than showing a zero.
 */

export type SyncBasis = 'measured' | 'assumed' | 'unknown';

export interface StreamSync {
  /** The stream as a person reads it: `video`, `joint telemetry`, `action`. */
  readonly stream: string;
  readonly basis: SyncBasis;
  readonly sentence: string;
  /** The worst measured gap to the playhead, in milliseconds, or null when nothing was measured. */
  readonly worstSkewMs: number | null;
}

export interface SyncContract {
  /** The weakest basis across the streams: a contract is only as good as the worst stream in it. */
  readonly basis: SyncBasis;
  /** The badge: `sync measured · worst 3.1 ms`, `sync assumed · shared frame index`, `skew unknown`. */
  readonly badge: string;
  /** One sentence, printed once at the top: what is true and what is being assumed. */
  readonly sentence: string;
  readonly streams: readonly StreamSync[];
}

/** What a reader found in one dataset, before any of it is turned into words. */
export interface SyncEvidence {
  /** Capture stamps per video frame, in seconds, when the dataset carries them. */
  readonly videoStamps: readonly number[] | null;
  /** Telemetry timestamps per row, in seconds, when the dataset carries them. */
  readonly telemetryStamps: readonly number[] | null;
  /** True when the rows carry a frame index, which is the colocation every LeRobot export has. */
  readonly sharedIndex: boolean;
  /** The frame rate `info.json` declares, when it declares one. */
  readonly fps: number | null;
}

const round = (value: number): number => Number(value.toFixed(1));

/**
 * The contract from what was found.
 *
 * The worst stream decides the badge: a dataset whose telemetry is measured and whose video is merely
 * colocated is `assumed`, because the playhead still cannot place the picture.
 */
export function contractFrom(evidence: SyncEvidence): SyncContract {
  const streams: StreamSync[] = [];

  if (evidence.videoStamps !== null && evidence.telemetryStamps !== null) {
    /** Both stamped: the difference is a measurement, so it is a number and not a reassurance. */
    const pairs = Math.min(evidence.videoStamps.length, evidence.telemetryStamps.length);
    let worst = 0;
    for (let index = 0; index < pairs; index += 1) {
      worst = Math.max(worst, Math.abs(evidence.videoStamps[index]! - evidence.telemetryStamps[index]!) * 1000);
    }
    streams.push({
      stream: 'video',
      basis: 'measured',
      sentence: `${String(pairs)} frames carry a capture stamp in the same clock domain as the telemetry`,
      worstSkewMs: round(worst),
    });
    streams.push({
      stream: 'joint telemetry',
      basis: 'measured',
      sentence: 'stamped per row, and compared against the picture frame by frame',
      worstSkewMs: round(worst),
    });
    return {
      basis: 'measured',
      badge: `sync measured · worst ${round(worst).toFixed(1)} ms`,
      sentence: `the picture and the telemetry were both stamped when they were captured, and they differ by at most ${round(worst).toFixed(1)} ms over ${String(pairs)} frames`,
      streams,
    };
  }

  if (evidence.telemetryStamps !== null || evidence.sharedIndex) {
    streams.push({
      stream: 'video',
      basis: 'assumed',
      sentence:
        evidence.fps === null
          ? 'the video carries no per-frame capture stamp, so its frame is a position in the file rather than an instant'
          : `the video carries no per-frame capture stamp, so its frame times are derived from the declared ${String(evidence.fps)} fps`,
      worstSkewMs: null,
    });
    streams.push({
      stream: 'joint telemetry',
      basis: evidence.telemetryStamps === null ? 'assumed' : 'measured',
      sentence:
        evidence.telemetryStamps === null
          ? 'no per-row timestamp, so its row is a position in the file too'
          : 'stamped per row, in the recording device’s own clock',
      worstSkewMs: null,
    });
    return {
      basis: 'assumed',
      badge: 'sync assumed · shared frame index',
      sentence:
        'the streams are colocated by a shared row index and nothing established that they happened at the same instant: this playhead assumes simultaneity rather than measuring it',
      streams,
    };
  }

  streams.push({ stream: 'video', basis: 'unknown', sentence: 'no stamps and no shared index were read', worstSkewMs: null });
  return {
    basis: 'unknown',
    badge: 'skew unknown',
    sentence:
      'this dataset carries neither capture stamps nor a shared frame index, so nothing can be said about whether its streams are simultaneous',
    streams,
  };
}
