import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import type { BudgetReport } from '../../../../shared/governor';
import {
  classifyOffset,
  columnsFor,
  framesBehind,
  demotionSentence,
  formatOffset,
  framePeriodMs,
} from './wall';

export interface WallStream {
  readonly id: string;
  /** What the wall calls this camera, which is what a demotion names. */
  readonly name: string;
  /** A URL the video element can load. */
  readonly src: string;
  /** Where this camera's recording starts inside that file, in seconds. */
  readonly fromSeconds: number;
  readonly fps: number;
  readonly width: number;
  readonly height: number;
}

/**
 * The clock every tile is measured against. `secondsAt` is a function of the
 * timestamp a frame was presented at, so an offset is the distance between the
 * picture on screen and where the playhead had got to when it arrived.
 */
export interface Playhead {
  secondsAt(nowMs: number): number;
  /**
   * Moves the origin so that the playhead read `seconds` at `nowMs`. The wall
   * calls it once, on the first frame any tile presents, because a clock that
   * starts before the decoders do reports their startup latency as if it were
   * drift and every tile reads late for the whole session.
   */
  align(nowMs: number, seconds: number): void;
  readonly playing: boolean;
  readonly rate: number;
}

/** A playhead that runs at a rate from a fixed origin. */
export function usePlayhead({ playing, rate = 1 }: { playing: boolean; rate?: number }): Playhead {
  const origin = useRef({ at: performance.now(), seconds: 0 });
  const paused = useRef(0);

  useEffect(() => {
    if (!playing) {
      paused.current = origin.current.seconds + ((performance.now() - origin.current.at) / 1000) * rate;
      return;
    }
    origin.current = { at: performance.now(), seconds: paused.current };
  }, [playing, rate]);

  return useMemo(
    () => ({
      secondsAt: (nowMs: number) => origin.current.seconds + ((nowMs - origin.current.at) / 1000) * rate,
      align: (nowMs: number, seconds: number) => {
        origin.current = { at: nowMs, seconds };
      },
      playing,
      rate,
    }),
    [playing, rate],
  );
}

interface TileProps {
  readonly stream: WallStream;
  readonly playhead: Playhead;
  readonly rung: string | null;
  /** Called on the first frame this tile presents, so the wall can anchor once. */
  readonly onFirstFrame: (nowMs: number, seconds: number) => void;
  /** The wall holds every tile until all of them have a picture to show. */
  readonly released: boolean;
  readonly onReady: () => void;
  /** True when this tile is the one the reader opened at full size. */
  readonly opened: boolean;
  /** Where inside the recording this wall started, in seconds. */
  readonly startOffset: number;
  /** Absent when the wall is a plain capture with nothing to open. */
  readonly onOpen?: (() => void) | undefined;
}

/**
 * One camera. The video element is the picture and `requestVideoFrameCallback`
 * is the only honest source for what is actually being shown, so the offset on
 * the badge is measured from the frame that was presented rather than assumed
 * from the element's current time.
 */
function WallTile({
  stream,
  playhead,
  rung,
  onFirstFrame,
  released,
  onReady,
  opened,
  onOpen,
  startOffset,
}: TileProps): JSX.Element {
  const video = useRef<HTMLVideoElement>(null);
  const [offsetMs, setOffsetMs] = useState<number | null>(null);
  const [corrections, setCorrections] = useState(0);

  useEffect(() => {
    const element = video.current;
    if (!element || !released) {
      return;
    }
    element.currentTime = stream.fromSeconds + startOffset;
    void element.play().catch(() => undefined);
  }, [released, startOffset, stream.fromSeconds]);

  useEffect(() => {
    const element = video.current;
    if (!element || typeof element.requestVideoFrameCallback !== 'function') {
      return;
    }
    let cancelled = false;
    let handle = 0;
    let lastCorrection = 0;
    let presented = 0;

    /**
     * A tile is corrected only once it is two frame periods out, and then at most
     * twice a second. Seeking a video costs tens of milliseconds, so a correction
     * every frame is a stall followed by a stall: the tolerance has to be wide
     * enough that drift is left alone and the latency it fixes is real.
     */
    const CORRECT_AT_PERIODS = 2;
    const CORRECT_QUIET_MS = 500;

    const onFrame = (_now: number, metadata: VideoFrameCallbackMetadata): void => {
      if (cancelled) {
        return;
      }
      const shown = metadata.mediaTime - stream.fromSeconds;
      if (presented === 0) {
        onFirstFrame(metadata.expectedDisplayTime, shown);
      }
      presented += 1;
      const expected = playhead.secondsAt(metadata.expectedDisplayTime);
      const behind = framesBehind(expected, shown, stream.fps);
      const offset = (behind * 1000) / stream.fps;
      setOffsetMs(offset);
      const today = performance.now();
      if (
        Math.abs(offset) > framePeriodMs(stream.fps) * CORRECT_AT_PERIODS &&
        today - lastCorrection > CORRECT_QUIET_MS
      ) {
        lastCorrection = today;
        element.currentTime = stream.fromSeconds + startOffset + Math.max(0, expected);
        setCorrections((count) => count + 1);
      }
      handle = element.requestVideoFrameCallback(onFrame);
    };

    handle = element.requestVideoFrameCallback(onFrame);
    return () => {
      cancelled = true;
      if (typeof element.cancelVideoFrameCallback === 'function') {
        element.cancelVideoFrameCallback(handle);
      }
    };
  }, [onFirstFrame, playhead, startOffset, stream.fps, stream.fromSeconds]);

  const classified = offsetMs === null ? null : classifyOffset(offsetMs, stream.fps);
  const [footage, setFootage] = useState<'waiting' | 'ready' | 'missing'>('waiting');

  return (
    <figure
      className={opened ? 'wall-tile is-opened' : 'wall-tile'}
      data-tile={stream.id}
      data-name={stream.name}
      data-opened={opened ? 'true' : 'false'}
      data-offset-ms={offsetMs === null ? '' : offsetMs.toFixed(3)}
      data-late={classified?.late === true ? 'true' : 'false'}
      data-corrections={corrections}
    >
      <video
        ref={video}
        className="wall-frame"
        src={stream.src}
        muted
        playsInline
        preload="auto"
        onError={() => setFootage('missing')}
        onLoadedData={() => setFootage('ready')}
        data-footage-ready={footage === 'ready' ? 'yes' : undefined}
        onLoadedMetadata={(event) => {
          // Held at the wall's start position until every tile is ready, so the
          // cameras begin on one frame instead of on whichever element finished
          // loading first.
          event.currentTarget.currentTime = stream.fromSeconds + startOffset;
          onReady();
        }}
      />
      {footage === 'ready' ? null : (
        <span className="wall-empty" data-footage={footage} title={footage === 'missing' ? `No video file at ${stream.src}` : 'Loading video'}>
          {footage === 'missing' ? 'No video' : 'Loading video'}
        </span>
      )}
      <figcaption className="wall-badge">
        {onOpen === undefined ? (
          <span className="wall-name">{stream.name}</span>
        ) : (
          <button
            type="button"
            className="wall-name wall-open"
            aria-pressed={opened}
            title={opened ? 'Return this camera to the wall' : 'Open this camera at full size'}
            onClick={onOpen}
          >
            {stream.name}
          </button>
        )}
        {opened ? <span className="wall-rung">full size</span> : null}
        {rung !== null && rung !== 'full' ? <span className="wall-rung">{rung}</span> : null}
        <span className={classified?.late === true ? 'wall-offset is-late' : 'wall-offset'}>
          {offsetMs === null ? 'sync unknown' : formatOffset(offsetMs)}
        </span>
      </figcaption>
    </figure>
  );
}

export interface CameraWallProps {
  readonly streams: readonly WallStream[];
  /** The governor's answer, or null when it has not answered yet. */
  readonly budget: BudgetReport | null;
  /** The tile the reader opened at full size, if any. */
  readonly opened?: string | null;
  /** Absent when the wall is a plain capture with nothing to open. */
  readonly onOpen?: (id: string) => void;
  /** Where inside the recording to start, which is how an audit arrives at a frame. */
  readonly startOffsetSeconds?: number;
}

/**
 * The wall. It renders the budget the main process computed and never computes
 * one itself: a demoted tile is demoted because `allocateBudget` said so, and the
 * sentence printed under the grid is that answer's own words.
 */
export function CameraWall({
  streams,
  budget,
  opened = null,
  onOpen,
  startOffsetSeconds = 0,
}: CameraWallProps): JSX.Element {
  const playhead = usePlayhead({ playing: true });
  const [ready, setReady] = useState(0);
  const released = ready >= streams.length && streams.length > 0;
  const anchored = useRef(false);
  const anchor = useCallback(
    (nowMs: number, seconds: number) => {
      if (!anchored.current) {
        anchored.current = true;
        playhead.align(nowMs, seconds);
      }
    },
    [playhead],
  );
  const columns = columnsFor(streams.length);
  const rungOf = (id: string): string | null =>
    budget?.tiles.find((tile) => tile.id === id)?.rung ?? null;
  const sentence = budget === null ? null : demotionSentence(budget.demoted);
  const used = budget === null ? null : budget.usedMpPerSecond;
  const total = budget === null ? null : budget.budgetMpPerSecond;
  const share = used === null || total === null || total <= 0 ? 0 : Math.min(1, used / total);

  return (
    <div className="wall" data-columns={columns} data-tiles={streams.length}>
      <div className="wall-grid" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
        {streams.map((stream) => (
          <WallTile
            key={stream.id}
            stream={stream}
            playhead={playhead}
            rung={rungOf(stream.id)}
            onFirstFrame={anchor}
            released={released}
            onReady={() => setReady((count) => count + 1)}
            opened={opened === stream.id}
            startOffset={startOffsetSeconds}
            onOpen={onOpen === undefined ? undefined : () => onOpen(stream.id)}
          />
        ))}
      </div>

      {sentence === null ? null : (
        <p className="wall-sentence" data-demoted={budget?.demoted.length ?? 0}>
          {sentence}
        </p>
      )}

      {(budget?.refused ?? []).map((refusal) => (
        <p className="wall-refusal" key={refusal.id} data-refused={refusal.id}>
          {refusal.reason}
        </p>
      ))}

      <div className="wall-budget">
        <div className="wall-budget-bar" aria-hidden="true">
          <div className="wall-budget-fill" style={{ width: `${share * 100}%` }} />
        </div>
        <span className="wall-budget-read mono">
          {used === null || total === null
            ? 'budget not measured'
            : `${Math.round(used)} / ${Math.round(total)} MP/s`}
        </span>
      </div>
    </div>
  );
}

/** The same wall without playback, for a station that has streams but no transport yet. */
export function useTileDemands(streams: readonly WallStream[], requestFull?: string) {
  return useCallback(
    () => ({
      tiles: streams.map((stream) => ({
        id: stream.id,
        name: stream.name,
        width: stream.width,
        height: stream.height,
        fps: stream.fps,
        lastScrubbed: 0,
      })),
      ...(requestFull === undefined ? {} : { requestFull }),
    }),
    [requestFull, streams],
  );
}
