import { useMemo, useState, type JSX } from 'react';
import { EmptyState } from '@renderer/components/EmptyState';
import { clockGaps, DEFAULT_TRACKS, frameAt, missingFrames, setTime, TRACKS, useTime, type Span, type TrackId } from './timeline';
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

export function InspectStation(props: { readonly episode?: InspectEpisode | null }): JSX.Element {
  const episode = props.episode ?? null;
  const cursor = useTime();
  const [tracks, setTracks] = useState<readonly TrackId[]>(DEFAULT_TRACKS);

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
        <EmptyState
          title="No episode to inspect"
          line="Inspect needs a recorded episode: frames, joint positions and the clock they arrived on."
          actionLabel="Open a dataset"
          onAction={() => undefined}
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
        </div>

        <div className="inspect-cameras" data-inspect-cameras>
          {cameraNames.map((camera) => (
            <div className="inspect-camera" key={camera} data-inspect-camera={camera}>
              <p className="inspect-pane-label">{camera}</p>
              <p className="inspect-camera-frame" data-inspect-camera-frame={camera}>frame {episode.indices[frame] ?? frame}</p>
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
        </div>
      </div>
    </section>
  );
}
