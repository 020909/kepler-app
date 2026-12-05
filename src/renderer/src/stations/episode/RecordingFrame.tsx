import { useEffect, useState, type JSX } from 'react';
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
}): JSX.Element | null {
  const bridge = typeof window === 'undefined' ? undefined : window.kepler;
  const [at, setAt] = useState(0);
  const [topic, setTopic] = useState<string | null>(null);
  const [frame, setFrame] = useState<{ topic: string; cameras: readonly string[]; dataUrl: string; at: number } | null>(null);

  useEffect(() => {
    setAt(0);
    setFrame(null);
  }, [props.root, props.episode]);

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
export function EpisodeVideos(props: { readonly root: string | null; readonly episode: number | null; readonly onTime?: (seconds: number) => void }): JSX.Element | null {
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
        <figure key={video.key} className="recording-frame">
          {/* Beta: a v3 mp4 holds many episodes; this one plays only its own span (from..to). */}
          <video
            src={mediaUrl(video.file)}
            controls
            muted
            playsInline
            preload="metadata"
            onLoadedMetadata={(event) => {
              if (video.from !== undefined) event.currentTarget.currentTime = video.from;
            }}
            onTimeUpdate={(event) => {
              const player = event.currentTarget;
              const from = video.from ?? 0;
              if (video.to !== undefined && player.currentTime >= video.to) {
                player.pause();
                player.currentTime = video.to;
              }
              if (player.currentTime < from) player.currentTime = from;
              props.onTime?.(player.currentTime - from);
            }}
          />
          <figcaption>
            <span title={video.file}>{video.key}</span>
          </figcaption>
        </figure>
      ))}
    </div>
  );
}
