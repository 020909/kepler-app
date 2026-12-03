import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from 'react';
import {
  POINT_CAP,
  SENSOR,
  budgetReadout,
  budgetSentence,
  cellFor,
  createSweep,
  formatCount,
  thin,
  type SensorSpec,
  type Sweep,
  type ThinResult,
} from './lidar';
import { SO101_SOURCE, scriptedPose } from './so101';
import { segmentsFor, toolPoint } from './kinematics';
import { createSpatialDraw, type SpatialDraw } from './render';
import { currentFrameBudget, frameDue, recordPaintedFrame } from '@renderer/design/frame-budget';

/** Ten seconds of the scripted reach when no episode is open: a clock, not an episode. */
const SIM_SECONDS = 10;
const SIM_FPS = 30;
/** Rays one animation frame may cast, before the loop measures itself and adjusts. */
const CHUNK = 65_536;

/**
 * A fill rate named by the capture harness, `#sweep=4096`. A revolution is
 * finished in about a second here, which is faster than a screenshot can be
 * taken, so the harness pins the slice to catch the surface mid sweep and prove
 * the count is printed before it is finished. Nothing in the application sets
 * this; a reader drags the playhead like anybody else.
 */
/**
 * `#paint=hold` keeps the drawing buffer after a frame is composited, which is the
 * only way a harness can read the viewport back as pixels. It costs a copy per
 * frame, so the application never asks for it.
 */
export function capturedPaint(hash: string): boolean {
  return new URLSearchParams(hash.replace(/^#/, '')).get('paint') === 'hold';
}

export function capturedChunk(hash: string): number | undefined {
  const wanted = new URLSearchParams(hash.replace(/^#/, '')).get('sweep');
  if (wanted === null) {
    return undefined;
  }
  if (wanted === 'slow') {
    return 4096;
  }
  const parsed = Number(wanted);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : undefined;
}

export interface SpatialViewportProps {
  /** Frames in the episode at the playhead. */
  readonly frames?: number;
  readonly fps?: number;
  /** Where the playhead starts, in seconds. The audit's arrival, when there is one. */
  readonly startSeconds?: number;
  /** Overrides the fill rate. A test needs a sweep that finishes without a clock. */
  readonly raysPerFrame?: number;
  /** Overrides the instrument, for the same reason. */
  readonly sensor?: SensorSpec;
}

type Phase = 'sweeping' | 'ready';

/**
 * The spatial view: the arm at the playhead, and the sweep it would produce.
 *
 * The count in the corner is the reason this surface exists. It is printed in
 * every state — filling, complete, and with no picture at all — because a
 * spatial view that thins without saying so is the same class of error as a
 * stale sample, and it is the one thing a reader cannot check for themselves.
 *
 * What is drawn is synthetic and the surface says so in words, in the frame
 * rather than behind a disclosure: the arm is the SO-101's published model, the
 * pose is scripted because no recording here carries joint states, and the cloud
 * was cast a moment ago by this window rather than measured by anything.
 */
export function SpatialViewport({
  frames,
  fps,
  startSeconds,
  raysPerFrame,
  sensor,
}: SpatialViewportProps): JSX.Element {
  const rate = fps !== undefined && fps > 0 ? fps : SIM_FPS;
  const total = frames !== undefined && frames > 0 ? frames : SIM_SECONDS * SIM_FPS;
  const instrument = sensor ?? SENSOR;
  const rays = instrument.beams * instrument.azimuth;
  const chunkSource =
    raysPerFrame ?? capturedChunk(typeof window === 'undefined' ? '' : window.location.hash);

  const [frame, setFrame] = useState(() =>
    Math.min(total - 1, Math.max(0, Math.round((startSeconds ?? 0) * rate))),
  );
  const [phase, setPhase] = useState<Phase>('sweeping');
  const [cast, setCast] = useState(0);
  const [result, setResult] = useState<ThinResult | null>(null);
  const [drawing, setDrawing] = useState<'webgl' | 'none'>('webgl');
  /**
   * What the last frame asked the GPU for. It is not a number the product needs
   * and it is not decoration either: a viewport that draws nothing is a failure
   * that looks exactly like an empty room, and this is the attribute that tells
   * the two apart in a capture.
   */
  const [calls, setCalls] = useState(0);

  const canvas = useRef<HTMLCanvasElement | null>(null);
  const surface = useRef<HTMLDivElement | null>(null);
  const draw = useRef<SpatialDraw | null>(null);
  const sweep = useRef<Sweep | null>(null);

  const seconds = frame / rate;
  const pose = useMemo(() => scriptedPose(seconds), [seconds]);
  const tool = useMemo(() => toolPoint(pose), [pose]);

  // The scene is made once. A machine without WebGL gets a sentence instead of a
  // picture, and the count still runs: the sweep is arithmetic and the drawing is
  // not, so one of them working is not the other one failing.
  useEffect(() => {
    const element = canvas.current;
    if (element === null) {
      return;
    }
    const made = createSpatialDraw(element, {
      preserveDrawingBuffer: capturedPaint(typeof window === 'undefined' ? '' : window.location.hash),
    });
    if (made === null) {
      setDrawing('none');
      return;
    }
    draw.current = made;
    made.setPose(pose);
    made.render();
    return () => {
      made.dispose();
      draw.current = null;
    };
    // The pose at mount is the pose the first frame drew; later poses go through
    // the effect below so a scrub does not rebuild the renderer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const made = draw.current;
    if (made === null) {
      return;
    }
    made.setPose(pose);
    made.render();
  }, [pose]);

  // The canvas follows its pane. The picture is redrawn rather than stretched,
  // so a resize cannot leave a frame that says it is one size and is another.
  useEffect(() => {
    const element = surface.current;
    const made = draw.current;
    if (element === null || made === null || typeof ResizeObserver === 'undefined') {
      return;
    }
    const ratio = typeof window === 'undefined' ? 1 : Math.min(2, window.devicePixelRatio || 1);
    const observer = new ResizeObserver(() => {
      const width = Math.max(1, element.clientWidth);
      const height = Math.max(1, element.clientHeight);
      made.resize(width, height, ratio);
      made.render();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  /**
   * The sweep, filled a slice per animation frame. Two million rays are not a
   * frame's work on a busy laptop, so the slice is measured and adjusted rather
   * than fixed: the cloud arrives the way a spinning sensor's does, and the count
   * says how much of the revolution is in while it does.
   */
  useEffect(() => {
    const cell = cellFor(segmentsFor(pose));
    let current = sweep.current;
    if (current === null || current.rays !== rays) {
      current = createSweep(cell, instrument);
      sweep.current = current;
    } else {
      current.reset(cell);
    }
    const held = current;
    setPhase('sweeping');
    setResult(null);
    setCast(0);

    let cancelled = false;
    let handle = 0;
    let chunk = chunkSource ?? CHUNK;
    /**
     * The stamp of the last frame this loop drew anything for. The loop keeps asking for frames so
     * it wakes at the compositor's rate, and the budget decides which of them it draws: in the
     * 30 fps resource mode every other frame arrives inside the budget and is dropped unread, which
     * is the difference between promising 30 frames and painting 60 with a smaller chunk.
     */
    let drawnAt = 0;
    const tick = (stamp?: number): void => {
      if (cancelled) {
        return;
      }
      const now = typeof stamp === 'number' ? stamp : typeof performance === 'undefined' ? drawnAt : performance.now();
      if (!frameDue(now, drawnAt, currentFrameBudget())) {
        handle = requestAnimationFrame(tick);
        return;
      }
      drawnAt = now;
      recordPaintedFrame(now);
      if (held.cast < held.rays) {
        const started = typeof performance === 'undefined' ? 0 : performance.now();
        held.step(chunk);
        setCast(held.cast);
        if (typeof performance !== 'undefined' && chunkSource === undefined) {
          const spent = performance.now() - started;
          if (spent > 18) {
            chunk = Math.max(4096, Math.floor(chunk / 2));
          } else if (spent < 8) {
            chunk = Math.min(262_144, chunk * 2);
          }
        }
        draw.current?.render();
        handle = requestAnimationFrame(tick);
        return;
      }
      const thinned = thin(held, POINT_CAP);
      setResult(thinned);
      setPhase('ready');
      const made = draw.current;
      if (made !== null && thinned.kept > 0) {
        const kept = thinned.indices;
        const positions = new Float32Array(kept.length * 3);
        const ranges = new Float32Array(kept.length);
        const intensities = new Float32Array(kept.length);
        for (let at = 0; at < kept.length; at += 1) {
          const index = kept[at] as number;
          positions[at * 3] = held.positions[index * 3] as number;
          positions[at * 3 + 1] = held.positions[index * 3 + 1] as number;
          positions[at * 3 + 2] = held.positions[index * 3 + 2] as number;
          ranges[at] = held.ranges[index] as number;
          intensities[at] = (held.intensity[index] as number) / 255;
        }
        made.setPoints(positions, ranges, intensities);
        made.render();
        setCalls(made.stats().calls);
      }
    };
    handle = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      cancelAnimationFrame(handle);
    };
    // The sweep is rebuilt for the pose and the instrument and nothing else.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pose, rays, chunkSource, instrument]);

  const onPointerDown = useCallback((event: ReactPointerEvent<HTMLCanvasElement>) => {
    const made = draw.current;
    if (made === null) {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    let last = { x: event.clientX, y: event.clientY };
    const move = (moved: PointerEvent): void => {
      made.orbit(-(moved.clientX - last.x) * 0.008, (moved.clientY - last.y) * 0.006);
      made.render();
      last = { x: moved.clientX, y: moved.clientY };
    };
    const up = (): void => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }, []);

  const onWheel = useCallback((event: ReactWheelEvent<HTMLCanvasElement>) => {
    const made = draw.current;
    if (made === null) {
      return;
    }
    made.zoom(event.deltaY > 0 ? 1.06 : 0.94);
    made.render();
  }, []);

  const count = phase === 'ready' && result !== null
    ? budgetReadout(result.kept, result.raw)
    : `${formatCount(cast)}/${formatCount(rays)}`;
  const caption = phase === 'ready' && result !== null
    ? 'drawn / returned'
    : 'cast / rays · filling';
  const budget = phase === 'ready' && result !== null
    ? budgetSentence(result)
    : `cap ${formatCount(POINT_CAP)} \u00b7 one revolution arriving`;

  return (
    <section
      className="spatial"
      data-spatial
      data-spatial-phase={phase}
      data-spatial-count={count}
      data-spatial-kept={result?.kept ?? 0}
      data-spatial-raw={result?.raw ?? 0}
      data-spatial-rays={rays}
      data-spatial-cap={POINT_CAP}
      data-spatial-tool={tool.map((value) => value.toFixed(3)).join(',')}
      data-spatial-calls={calls}
      aria-label="Spatial view"
    >
      <div className="spatial-frame" ref={surface}>
        <canvas className="spatial-canvas" ref={canvas} onPointerDown={onPointerDown} onWheel={onWheel} />
        <div className="spatial-readout">
          <p className="spatial-count mono">{count}</p>
          <p className="spatial-caption">{caption}</p>
        </div>
        <div className="spatial-words">
          <p
            className="spatial-synthetic k-badge"
            data-tone="warn"
            data-variant="dot"
            title={`Synthetic sweep, not a measurement: ${instrument.beams} \u00d7 ${instrument.azimuth} rays cast in this window against the ${SO101_SOURCE.robot} published as ${SO101_SOURCE.model}, at a scripted pose. No lidar, no rig and no recorded joint states exist on this machine.`}
          >
            <span className="k-badge-dot" aria-hidden="true" />
            <span className="spatial-mark">Synthetic</span>
            <span className="k-visually-hidden">
              {` synthetic sweep, not a measurement: ${instrument.beams} \u00d7 ${instrument.azimuth} rays cast in this window against the ${SO101_SOURCE.robot} published as ${SO101_SOURCE.model}, at a scripted pose. No lidar, no rig and no recorded joint states exist on this machine.`}
            </span>
          </p>
          <p className="spatial-budget k-badge mono" title={budget}>{budget}</p>
          {drawing === 'none' ? (
            <p
              className="spatial-budget spatial-nodraw k-badge"
              title="No WebGL on this machine: the sweep is counted and not drawn."
            >
              no WebGL
              <span className="k-visually-hidden">: the sweep is counted and not drawn</span>
            </p>
          ) : null}
        </div>
      </div>
      <div className="spatial-transport">
        <input
          className="spatial-scrub"
          type="range"
          min={0}
          max={Math.max(0, total - 1)}
          value={frame}
          aria-label="Playhead"
          onChange={(event) => setFrame(Number(event.target.value))}
        />
        <p className="spatial-time mono">
          {`t ${seconds.toFixed(2)} s \u00b7 frame ${frame + 1} of ${total}`}
        </p>
        <p className="spatial-pose mono">
          {`tool ${tool.map((value) => value.toFixed(2)).join(', ')} m`}
        </p>
      </div>
    </section>
  );
}
