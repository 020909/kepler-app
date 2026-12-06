import { useMemo, useState, type JSX } from 'react';
import { ScanSearch } from 'lucide-react';
import { EmptyState } from '@renderer/components/EmptyState';
import { clockGaps, DEFAULT_TRACKS, frameAt, missingFrames, setTime, TRACKS, useTime, type Span, type TrackId } from './timeline';
import { attachRange, attachedRange, type AttachedRange } from './attachment';
import './inspect.css';

/**
 * Inspect: the 3D viewport, the camera grid, the timeline and one time cursor.
 *
 * One cursor is the point of the station. A single frame number is read by all three panes, so a
 * person scrubbing cannot end up looking at joint 40 in the plot while the viewport shows frame 12.
 * The timeline draws gaps as gaps: a dropped frame stretch is a hole, not a stretch of the frame
 * before it, and a clock jump is a hatched span labelled with how far the clock moved.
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

export function InspectStation(props: { readonly episode?: InspectEpisode | null; readonly onOpenDataset?: () => void }): JSX.Element {
  const episode = props.episode ?? null;
  const cursor = useTime();
  const [tracks, setTracks] = useState<readonly TrackId[]>(DEFAULT_TRACKS);
  /** The range being marked, and the one already handed to the agent. */
  const [marks, setMarks] = useState<{ readonly from: number | null; readonly to: number | null }>({ from: null, to: null });
  const [attached, setAttached] = useState<AttachedRange | null>(() => attachedRange());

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
  const cameraNames = episode.cameras ?? ['wrist', 'front'];
  const missing = gaps.filter((span) => span.kind === 'missing-frame').reduce((sum, span) => sum + span.size, 0);

  return (
    <section className="station inspect" data-station="inspect" data-inspect-episode={episode.id}>
      <div className="station-head">
        <h1 className="station-title">Inspect</h1>
        <p className="station-statement">
          {total} frames of {episode.id}
          {missing === 0 ? '' : ` · ${missing} frame${missing === 1 ? '' : 's'} missing`}
        </p>
      </div>

      <div className="inspect-body">
        <div className="inspect-viewport" data-inspect-viewport data-frame={frame}>
          <p className="inspect-pane-label">Viewport</p>
          <p className="inspect-pose" data-inspect-pose>
            frame {episode.indices[frame] ?? frame} · {tracks.includes('contact') ? 'contact track on' : 'contact track off'}
          </p>
          {/*
           * B5: the door made this station reachable, so its empty panes have to say what they are.
           * There is no 3D renderer or camera playback in this build; what Inspect reads is the
           * dataset's own frame indices, arrival timing and spans, and the timeline below.
           */}
          <p className="inspect-none" data-inspect-no-viewport="">
            This build has no 3D viewport or camera playback here. Inspect reads the episode’s own frame indices, arrival timing and camera spans; the timeline, the marks and the tracks below are that reading.
          </p>
        </div>

        <div className="inspect-cameras" data-inspect-cameras>
          {cameraNames.map((camera) => (
            <div className="inspect-camera" key={camera} data-inspect-camera={camera}>
              <p className="inspect-pane-label">{camera}</p>
              <p className="inspect-camera-frame" data-inspect-camera-frame={camera}>frame {episode.indices[frame] ?? frame}</p>
              <p className="inspect-none">The frame index is read from the dataset; the picture is in Visualise.</p>
            </div>
          ))}
        </div>

        <div className="inspect-tracks" role="group" aria-label="Timeline tracks">
          {TRACKS.map((track) => (
            <button
              key={track.id}
              type="button"
              className="inspect-track-toggle"
              data-inspect-track={track.id}
              aria-pressed={tracks.includes(track.id)}
              onClick={() => setTracks(tracks.includes(track.id) ? tracks.filter((id) => id !== track.id) : [...tracks, track.id])}
            >
              {track.label}
              <span className="inspect-track-unit">{track.unit}</span>
            </button>
          ))}
        </div>

        <div className="inspect-timeline" data-inspect-timeline>
          <div className="inspect-timeline-bar" style={{ ['--inspect-cursor' as string]: `${total <= 1 ? 0 : (frame / (total - 1)) * 100}%` } as never} data-inspect-cursor={frame}>
            {gaps.map((span) => (
              <span
                key={`${span.kind}:${span.from}`}
                className="inspect-gap"
                data-inspect-gap={span.kind}
                data-gap-size={span.size}
                title={`${span.kind === 'missing-frame' ? `${span.size} missing frames` : `${span.size} ms clock gap`}`}
                style={{
                  left: `${total <= 1 ? 0 : (span.from / (total - 1)) * 100}%`,
                  width: `${Math.max(1, total <= 1 ? 1 : ((span.to - span.from + 1) / (total - 1)) * 100)}%`,
                }}
              />
            ))}
          </div>
          <input
            type="range"
            className="inspect-scrub"
            data-inspect-scrub
            min={0}
            max={Math.max(0, total - 1)}
            value={frame}
            aria-label="Frame"
            onChange={(event) => setTime(frameAt(Number(event.target.value) / Math.max(1, total - 1), total))}
          />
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
