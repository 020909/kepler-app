import { useMemo, useState, type JSX } from 'react';
import { ScanSearch } from 'lucide-react';
import { EmptyState } from '@renderer/components/EmptyState';
import { clockGaps, frameAt, missingFrames, setTime, useTime, type Span } from './timeline';
import { attachRange, attachedRange, type AttachedRange } from './attachment';
import { EpisodeVideos, RecordingFrame } from '../episode/RecordingFrame';
import { JointPlot } from '../episode/JointPlot';
import './inspect.css';

/**
 * Inspect: the camera, the joint plot, the timeline and one cursor.
 *
 * One cursor is the point of the station. The camera frame, the joint playhead and the timeline read
 * the same frame number, so scrubbing cannot leave the picture at frame 40 while the plot shows 12.
 * The timeline draws gaps as gaps: a dropped frame stretch is a hole, not a stretch of the frame
 * before it, and a clock jump is a hatched span labelled with how far the clock moved.
 *
 * The media is the episode's own. A LeRobot folder plays its camera span; a ROS 2 recording reads the
 * compressed frame the bag holds; a folder with neither says so in one sentence instead of two large
 * empty panes. Clicking Inspect is therefore a place to look, not a signpost to another station.
 */
export interface InspectEpisode {
  readonly id: string;
  /** Frame indices as delivered. They are expected to be consecutive; when they are not, that is a gap. */
  readonly indices: readonly number[];
  /** Wall-clock arrival of each delivered frame, in milliseconds. */
  readonly arrivalsMs?: readonly number[];
  readonly nominalMs?: number;
  readonly cameras?: readonly string[];
}

export function InspectStation(props: {
  readonly episode?: InspectEpisode | null;
  readonly root?: string | null;
  readonly episodeNumber?: number | null;
  readonly fps?: number;
  readonly frames?: number;
  readonly codebaseVersion?: string;
  readonly onOpenDataset?: () => void;
}): JSX.Element {
  const episode = props.episode ?? null;
  const cursor = useTime();
  /** The range being marked, and the one already handed to the agent. */
  const [marks, setMarks] = useState<{ readonly from: number | null; readonly to: number | null }>({ from: null, to: null });
  const [attached, setAttached] = useState<AttachedRange | null>(() => attachedRange());
  /** What the media really answered: null while reading, then a count or a decoded frame. */
  const [videoCount, setVideoCount] = useState<number | null>(null);
  const [frameReady, setFrameReady] = useState<boolean | null>(null);
  const [hasPlot, setHasPlot] = useState<boolean | null>(null);

  const gaps = useMemo<readonly Span[]>(() => {
    if (episode === null) return [];
    const dropped = missingFrames(episode.indices);
    const clock = episode.arrivalsMs === undefined ? [] : clockGaps(episode.arrivalsMs, episode.nominalMs ?? 0);
    return [...dropped, ...clock];
  }, [episode]);

  if (episode === null) {
    return (
      <section className="station inspect" data-station="inspect">
        <div className="station-head">
          <h1 className="station-title">Inspect</h1>
        </div>
        <EmptyState icon={ScanSearch}
          title="No episode to inspect"
          line="Record an episode to inspect it. Inspect reads its frames, joint positions and the clock they arrived on."
          actionLabel="Open a dataset"
          onAction={() => props.onOpenDataset?.()}
        />
      </section>
    );
  }

  const total = episode.indices.length;
  const frame = Math.min(cursor, Math.max(0, total - 1));
  const cameraNames = episode.cameras ?? [];
  const fps = props.fps !== undefined && props.fps > 0 ? props.fps : episode.nominalMs !== undefined && episode.nominalMs > 0 ? 1000 / episode.nominalMs : 0;
  const frames = props.frames !== undefined && props.frames > 0 ? props.frames : total;
  const firstIndex = episode.indices[0] ?? 0;
  const lastIndex = episode.indices[total - 1] ?? Math.max(0, total - 1);
  const indexRange = Math.max(1, lastIndex - firstIndex);
  /** The recording's own clock, relative to its first row; a dropped frame is a jump, not a stretch. */
  const arrivalAt = (position: number): number | null => {
    const arrivals = episode.arrivalsMs;
    if (arrivals === undefined || arrivals.length === 0) return null;
    const first = arrivals[0];
    const value = arrivals[Math.min(position, arrivals.length - 1)];
    if (first === undefined || value === undefined) return null;
    return Math.max(0, (value - first) / 1000);
  };
  const seconds = arrivalAt(frame) ?? (fps > 0 ? frame / fps : 0);
  const recordedSeconds = arrivalAt(total - 1);
  const duration = recordedSeconds === null ? (fps > 0 ? Math.max(0, frames / fps) : 0) : Math.max(recordedSeconds, fps > 0 ? frames / fps : 0);
  const missing = gaps.filter((span) => span.kind === 'missing-frame').reduce((sum, span) => sum + span.size, 0);
  const lerobot = props.codebaseVersion?.startsWith('lerobot') === true;
  const canPlay = props.root != null && props.episodeNumber != null;
  /** A frame the person picked becomes the one time every pane reads. */
  const moveTo = (next: number): void => setTime(Math.max(0, Math.min(total - 1, next)));
  /** Seek by time, onto the delivered frame whose own timestamp is nearest. */
  const moveToSeconds = (next: number): void => {
    const arrivals = episode.arrivalsMs;
    if (arrivals !== undefined && arrivals.length > 0) {
      const first = arrivals[0] ?? 0;
      let best = 0;
      let bestDistance = Number.POSITIVE_INFINITY;
      for (let position = 0; position < Math.min(total, arrivals.length); position += 1) {
        const distance = Math.abs((arrivals[position] ?? first) - first - next * 1000);
        if (distance < bestDistance) {
          best = position;
          bestDistance = distance;
        }
      }
      moveTo(best);
      return;
    }
    if (fps <= 0) return;
    moveTo(Math.round(next * fps));
  };
  /** A gap's geometry uses the episode's frame numbers, not delivered-list positions. */
  const gapGeometry = gaps.map((span) => {
    if (span.kind === 'missing-frame') {
      const left = ((span.from - firstIndex) / indexRange) * 100;
      const width = ((span.to - span.from + 1) / indexRange) * 100;
      const safeLeft = Math.max(0, Math.min(99.5, left));
      return { span, left: safeLeft, width: Math.max(0.5, Math.min(100 - safeLeft, width)) };
    }
    const from = episode.indices[span.from] ?? firstIndex;
    const to = episode.indices[span.to] ?? from;
    const left = ((from - firstIndex) / indexRange) * 100;
    const width = ((to - from) / indexRange) * 100;
    const safeLeft = Math.max(0, Math.min(99.5, left));
    return { span, left: safeLeft, width: Math.max(0.5, Math.min(100 - safeLeft, width)) };
  });
  const sceneSentence =
    canPlay && lerobot && videoCount === 0
      ? 'This episode records no camera file in its folder; the joint plot and the timeline are its own rows.'
      : canPlay && !lerobot && frameReady === false
        ? 'This recording holds no compressed camera frame; the joint plot and the timeline are its own rows.'
        : null;

  return (
    <section className="station inspect" data-station="inspect" data-inspect-episode={episode.id}>
      <div className="station-head">
        <h1 className="station-title">Inspect</h1>
        <p className="station-statement">
          {total} frames of {episode.id}
          {missing === 0 ? '' : ` · ${missing} frame${missing === 1 ? '' : 's'} missing`}
          {fps > 0 ? ` · ${fps.toFixed(0)} fps` : ''}
        </p>
      </div>

      <div className="inspect-body">
        <div className="inspect-media" data-inspect-media data-frame={frame}>
          {cameraNames.length === 0 ? null : (
            <div className="inspect-cameras" data-inspect-cameras aria-label="Cameras in this episode">
              {cameraNames.map((camera) => (
                <span className="inspect-camera-name" key={camera} data-inspect-camera={camera} title={camera}>
                  {camera}
                </span>
              ))}
            </div>
          )}
          {canPlay && lerobot ? (
            <EpisodeVideos
              root={props.root ?? null}
              episode={props.episodeNumber ?? null}
              atSeconds={seconds}
              onTime={moveToSeconds}
              fps={fps}
              frames={frames}
              onCount={setVideoCount}
            />
          ) : canPlay ? (
            <RecordingFrame
              root={props.root ?? null}
              episode={props.episodeNumber ?? null}
              seconds={duration}
              atSeconds={seconds}
              onTime={moveToSeconds}
              onFrame={(next) => setFrameReady(next !== null)}
            />
          ) : null}
          {sceneSentence === null ? null : <p className="inspect-none" data-inspect-no-media>{sceneSentence}</p>}
          {canPlay && videoCount === null && frameReady === null && sceneSentence === null ? (
            <p className="inspect-none" data-inspect-media-reading>Reading this episode’s camera…</p>
          ) : null}
        </div>

        <JointPlot root={props.root ?? null} episode={props.episodeNumber ?? null} seconds={seconds} onLoaded={setHasPlot} />
        {hasPlot === false ? (
          <p className="inspect-none" data-inspect-no-joints>
            This episode records no joint columns, so there is no waveform to draw; its frame indices and arrivals are still below.
          </p>
        ) : null}

        <div className="inspect-timeline" data-inspect-timeline>
          <div className="inspect-timeline-bar" style={{ ['--inspect-cursor' as string]: `${((episode.indices[frame] ?? firstIndex) - firstIndex) / indexRange * 100}%` } as never} data-inspect-cursor={frame}>
            {gapGeometry.map(({ span, left, width }) => (
              <span
                key={`${span.kind}:${span.from}`}
                className="inspect-gap"
                data-inspect-gap={span.kind}
                data-gap-size={span.size}
                data-gap-left={left.toFixed(1)}
                data-gap-width={width.toFixed(1)}
                title={`${span.kind === 'missing-frame' ? `${span.size} missing frames` : `${span.size} ms clock gap`}`}
                style={{ left: `${left}%`, width: `${width}%` }}
              />
            ))}
            {[0, 0.25, 0.5, 0.75, 1].map((at) => (
              <span key={at} className="inspect-tick" style={{ left: `${at * 100}%` }} aria-hidden="true" />
            ))}
          </div>
          <div className="inspect-ticks" aria-hidden="true">
            {[0, 0.25, 0.5, 0.75, 1].map((at) => {
              /** The tick's frame and seconds both come from the same delivered-frame position. */
              const position = frameAt(at, total);
              const index = episode.indices[position] ?? firstIndex;
              const second = arrivalAt(position) ?? (fps > 0 ? position / fps : 0);
              return (
                <span key={at} className="inspect-tick-label mono" style={{ left: `${at * 100}%` }} data-inspect-tick-second={second.toFixed(2)}>
                  {fps > 0 ? `${String(index)}f · ${second.toFixed(1)}s` : `${String(index)}f`}
                </span>
              );
            })}
          </div>
          <input
            type="range"
            className="inspect-scrub"
            data-inspect-scrub
            min={0}
            max={Math.max(0, total - 1)}
            value={frame}
            aria-label="Frame"
            aria-valuetext={fps > 0 ? `frame ${episode.indices[frame] ?? frame}, ${seconds.toFixed(2)} seconds of ${duration.toFixed(2)}` : `frame ${episode.indices[frame] ?? frame}`}
            onChange={(event) => setTime(frameAt(Number(event.target.value) / Math.max(1, total - 1), total))}
          />
          <p className="inspect-cursor-line" data-inspect-cursor-line>
            <span className="mono">{`frame ${episode.indices[frame] ?? frame} of ${episode.indices[total - 1] ?? total - 1}`}</span>
            <span className="inspect-cursor-time mono">{fps > 0 ? `${seconds.toFixed(2)} s of ${duration.toFixed(2)} s` : 'frame rate not recorded'}</span>
            {gaps.length === 0 ? <span className="inspect-gap-legend" data-inspect-gap-legend="none">no dropped frames or clock jumps</span> : (
              <span className="inspect-gap-legend" data-inspect-gap-legend={gaps.length}>
                {`${gaps.length} gap${gaps.length === 1 ? '' : 's'} marked in the bar`}
              </span>
            )}
          </p>
          <div className="inspect-range" data-inspect-range={marks.from === null || marks.to === null ? 'unmarked' : 'marked'}>
            <button type="button" className="inspect-mark" data-inspect-mark="in" onClick={() => setMarks({ ...marks, from: frame })}>
              {`Mark in${marks.from === null ? '' : ` · ${episode.indices[marks.from] ?? marks.from}`}`}
            </button>
            <button type="button" className="inspect-mark" data-inspect-mark="out" onClick={() => setMarks({ ...marks, to: frame })}>
              {`Mark out${marks.to === null ? '' : ` · ${episode.indices[marks.to] ?? marks.to}`}`}
            </button>
            <button
              type="button"
              className="inspect-mark inspect-mark-attach"
              data-inspect-attach
              disabled={marks.from === null || marks.to === null}
              title={marks.from === null || marks.to === null ? 'mark both ends of the range first' : 'hand this range to the agent as a question that cannot move'}
              onClick={() => {
                if (marks.from === null || marks.to === null) return;
                setAttached(
                  attachRange({
                    episode: episode.id,
                    from: episode.indices[marks.from] ?? marks.from,
                    to: episode.indices[marks.to] ?? marks.to,
                    at: new Date(),
                  }),
                );
              }}
            >
              Attach this range
            </button>
          </div>
          {attached === null ? null : (
            <p className="inspect-attached mono" role="status" data-inspect-attached={attached.question}>
              {`attached to the agent: ${attached.question}`}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
