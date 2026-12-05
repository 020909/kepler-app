import { useEffect, useRef, useState, type JSX } from 'react';
import { mediaUrl } from '../../../../shared/media';

/**
 * K31: a ROS 2 recording's own camera, beside its joint plot. The frame is the one the recording
 * holds at the scrubbed time, shown as recorded (JPEG or PNG), with nothing re-encoded. Renders
 * nothing for a dataset without a compressed camera topic.
 */
export function RecordingFrame(props: {
  readonly root: string | null;
  readonly episode: number | null;
  readonly seconds: number;
  /** The time of the frame on screen, so the joint plot's playhead can stand at the same moment. */
  readonly onTime?: (seconds: number) => void;
  /** Launch: where to start, when a quality flag opened this episode at the second it names. */
  readonly startAt?: number;
}): JSX.Element | null {
  const bridge = typeof window === 'undefined' ? undefined : window.kepler;
  const [at, setAt] = useState(0);
  const [topic, setTopic] = useState<string | null>(null);
  const [frame, setFrame] = useState<{ topic: string; cameras: readonly string[]; dataUrl: string; at: number } | null>(null);

  useEffect(() => {
    setAt(props.startAt ?? 0);
    setFrame(null);
  }, [props.root, props.episode, props.startAt]);

  useEffect(() => {
    if (props.root === null || props.episode === null || typeof bridge?.dataFrame !== 'function') return undefined;
    let cancelled = false;
    const timer = setTimeout(() => {
      void bridge.dataFrame!({ root: props.root!, episode: props.episode!, seconds: at, ...(topic === null ? {} : { topic }) })
        .then((answer) => {
          if (cancelled) return;
          setFrame(answer);
          if (answer !== null) props.onTime?.(answer.at);
        })
        .catch(() => !cancelled && setFrame(null));
    }, 60);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [bridge, props.root, props.episode, at, topic]);

  if (frame === null) return null;
  const length = Math.max(props.seconds, at, 1);
  return (
    <figure className="recording-frame" data-recording-frame={frame.topic}>
      <img src={frame.dataUrl} alt={`${frame.topic} at ${frame.at.toFixed(2)} s`} />
      <figcaption>
        {frame.cameras.length > 1 ? (
          <select aria-label="Camera" value={frame.topic} onChange={(event) => setTopic(event.target.value)}>
            {frame.cameras.map((camera) => (
              <option key={camera} value={camera}>
                {camera}
              </option>
            ))}
          </select>
        ) : (
          <span title={frame.topic}>{frame.topic}</span>
        )}
        <input type="range" aria-label="Time in the recording" min={0} max={length} step={0.05} value={at} onChange={(event) => setAt(Number(event.target.value))} />
        <span className="recording-frame-time">{`${frame.at.toFixed(2)} s`}</span>
      </figcaption>
    </figure>
  );
}

/**
 * K31: a LeRobot v2 episode's cameras: one mp4 per camera per episode, played as stored. Playing or
 * seeking one moves the joint plot's playhead to the same time.
 */
export function EpisodeVideos(props: { readonly root: string | null; readonly episode: number | null; readonly onTime?: (seconds: number) => void; readonly startAt?: number }): JSX.Element | null {
  const bridge = typeof window === 'undefined' ? undefined : window.kepler;
  const [videos, setVideos] = useState<readonly { key: string; file: string; from?: number; to?: number }[]>([]);
  useEffect(() => {
    setVideos([]);
    if (props.root === null || props.episode === null || typeof bridge?.dataVideos !== 'function') return undefined;
    let cancelled = false;
    void bridge
      .dataVideos({ root: props.root, episode: props.episode })
      .then((found) => !cancelled && setVideos(found))
      .catch(() => !cancelled && setVideos([]));
    return () => {
      cancelled = true;
    };
  }, [bridge, props.root, props.episode]);
  if (videos.length === 0) return null;
  return (
    <div className="recording-videos" data-episode-videos={videos.length}>
      {videos.map((video) => (
        <SpanVideo key={video.key} video={video} startAt={props.startAt ?? 0} {...(props.onTime === undefined ? {} : { onTime: props.onTime })} />
      ))}
    </div>
  );
}

/**
 * Beta: one camera of one episode. A LeRobot v3 mp4 holds many episodes, so the native controls
 * showed the whole file (42:45 for PushT). This plays the episode's own span with its own play
 * button and timeline; a v2 file (one episode, no span) keeps the native controls.
 */
function SpanVideo(props: { readonly video: { key: string; file: string; from?: number; to?: number }; readonly onTime?: (seconds: number) => void; readonly startAt?: number }): JSX.Element {
  const { video } = props;
  const player = useRef<HTMLVideoElement>(null);
  const span = video.from !== undefined && video.to !== undefined ? { from: video.from, to: video.to } : null;
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const length = span === null ? 0 : Math.max(0, span.to - span.from);
  const seek = (seconds: number): void => {
    if (player.current !== null && span !== null) player.current.currentTime = span.from + seconds;
  };
  return (
    <figure className="recording-frame" data-episode-video={video.key}>
      <video
        ref={player}
        src={mediaUrl(video.file)}
        controls={span === null}
        muted
        playsInline
        preload="metadata"
        onLoadedMetadata={(event) => {
          // Launch: a flag opens the episode at its second; otherwise the episode's first frame.
          event.currentTarget.currentTime = (span?.from ?? 0) + (props.startAt ?? 0);
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(event) => {
          const element = event.currentTarget;
          const from = span?.from ?? 0;
          if (span !== null && element.currentTime >= span.to) {
            element.pause();
            element.currentTime = span.to;
          }
          if (element.currentTime < from) element.currentTime = from;
          setAt(element.currentTime - from);
          props.onTime?.(element.currentTime - from);
        }}
      />
      <figcaption>
        <span title={video.file}>{video.key}</span>
        {span === null ? null : (
          <>
            <button
              type="button"
              className="recording-play"
              aria-label={playing ? 'Pause' : 'Play'}
              onClick={() => {
                const element = player.current;
                if (element === null) return;
                if (element.paused) {
                  if (at >= length - 0.05) seek(0);
                  void element.play();
                } else element.pause();
              }}
            >
              {playing ? 'Pause' : 'Play'}
            </button>
            <input type="range" aria-label="Time in the episode" min={0} max={Math.max(length, 0.1)} step={0.05} value={Math.min(at, length)} onChange={(event) => seek(Number(event.target.value))} />
            <span className="recording-frame-time">{`${at.toFixed(1)} of ${length.toFixed(1)} s`}</span>
          </>
        )}
      </figcaption>
    </figure>
  );
}
