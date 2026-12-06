import { useEffect, useRef, useState, type JSX } from 'react';
import { mediaUrl } from '../../../../shared/media';
import { episodeClock, episodeFrame, formatClock } from '@renderer/stations/cameras/episode-clock';
import { readFreeze, sampleVideoFreeze, type FreezeReading } from './camera-freeze';

/**
 * K31: a ROS 2 recording's own camera, beside its joint plot. The frame is the one the recording
 * holds at the scrubbed time, shown as recorded (JPEG or PNG), with nothing re-encoded. Renders
 * nothing for a dataset without a compressed camera topic.
 */
/** How far Play and the step buttons move: the slider's own step, and about eight frames a second. */
const STEP = 0.1;
const TICK_MS = 120;

const round = (seconds: number): number => Math.round(seconds * 1000) / 1000;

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
  /** Play is a scrubber that moves itself: one recorded frame per tick over the bridge, not a video. */
  const [playing, setPlaying] = useState(false);
  const [topic, setTopic] = useState<string | null>(null);
  const [frame, setFrame] = useState<{ topic: string; cameras: readonly string[]; dataUrl: string; at: number } | null>(null);
  /** The recording's own length, so Play has an end that does not move as the playhead does. */
  const length = Math.max(props.seconds, 0.1);

  useEffect(() => {
    setAt(props.startAt ?? 0);
    setPlaying(false);
    setFrame(null);
  }, [props.root, props.episode, props.startAt]);

  useEffect(() => {
    if (!playing) return undefined;
    const timer = setInterval(() => {
      /** The updater only computes: stopping is an effect of `at` reaching the end, not a state
       * change inside another state's updater (React may run an updater twice). */
      setAt((previous) => Math.min(length, round(previous + STEP)));
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [playing, length]);

  useEffect(() => {
    if (playing && at >= length) setPlaying(false);
  }, [playing, at, length]);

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
        <button
          type="button"
          className="recording-play"
          aria-label={playing ? 'Pause' : 'Play'}
          title={playing ? 'Pause the recording' : 'Play the recording, one recorded frame at a time'}
          onClick={() => {
            // Play from the end starts over, which is what a second press on a finished clip expects.
            if (!playing && at >= length - STEP / 2) setAt(0);
            setPlaying(!playing);
          }}
        >
          {playing ? 'Pause' : 'Play'}
        </button>
        <button
          type="button"
          className="recording-step"
          aria-label={`Back ${STEP} s`}
          title={`Back ${STEP} s`}
          onClick={() => {
            setPlaying(false);
            setAt((previous) => Math.max(0, round(previous - STEP)));
          }}
        >
          ←
        </button>
        <button
          type="button"
          className="recording-step"
          aria-label={`Forward ${STEP} s`}
          title={`Forward ${STEP} s`}
          onClick={() => {
            setPlaying(false);
            setAt((previous) => Math.min(length, round(previous + STEP)));
          }}
        >
          →
        </button>
        <input
          type="range"
          aria-label="Time in the recording"
          min={0}
          max={length}
          step={0.05}
          value={Math.min(at, length)}
          onChange={(event) => {
            setPlaying(false);
            setAt(Number(event.target.value));
          }}
        />
        <span className="recording-frame-time">{`${frame.at.toFixed(2)} s`}</span>
      </figcaption>
    </figure>
  );
}

/**
 * K31: a LeRobot v2 episode's cameras: one mp4 per camera per episode, played as stored. Playing or
 * seeking one moves the joint plot's playhead to the same time.
 */
export function EpisodeVideos(props: {
  readonly root: string | null;
  readonly episode: number | null;
  readonly onTime?: (seconds: number) => void;
  readonly startAt?: number;
  /** The episode's frame rate and frame count, so the clock can name a clamped frame index. */
  readonly fps?: number;
  readonly frames?: number;
}): JSX.Element | null {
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
        <SpanVideo
          key={video.key}
          video={video}
          startAt={props.startAt ?? 0}
          fps={props.fps ?? 0}
          frames={props.frames ?? 0}
          {...(props.onTime === undefined ? {} : { onTime: props.onTime })}
        />
      ))}
    </div>
  );
}

/**
 * Beta: one camera of one episode. A LeRobot v3 mp4 holds many episodes, so the native controls
 * showed the whole file (42:45 for PushT). This plays the episode's own span with its own play
 * button and timeline; a v2 file (one episode, no span) keeps the native controls.
 */
function SpanVideo(props: {
  readonly video: { key: string; file: string; from?: number; to?: number };
  readonly onTime?: (seconds: number) => void;
  readonly startAt?: number;
  readonly fps: number;
  readonly frames: number;
}): JSX.Element {
  const { video } = props;
  const player = useRef<HTMLVideoElement>(null);
  const span = video.from !== undefined && video.to !== undefined ? { from: video.from, to: video.to } : null;
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  /** A1: the sampled freeze reading, or null until the person asks for one. */
  const [freeze, setFreeze] = useState<FreezeReading | null>(null);
  const [checking, setChecking] = useState(false);
  const checkFreeze = (): void => {
    if (span === null || checking) return;
    setChecking(true);
    void sampleVideoFreeze(mediaUrl(video.file), span.from, span.to, { every: 1, max: 45 })
      .then((samples) => setFreeze(readFreeze(samples, 1)))
      .catch(() => setFreeze({ sampled: 0, unreadable: 0, runs: [], longest: null, sentence: 'The camera file could not be read for a freeze check.' }))
      .finally(() => setChecking(false));
  };
  const length = span === null ? 0 : Math.max(0, span.to - span.from);
  /** The episode's own clock: the span's length, the clamped position and the frame it names. */
  const clock = episodeClock(span?.from ?? null, span?.to ?? null, span === null ? 0 : span.from + at);
  const frame = episodeFrame(at, props.fps, props.frames);
  /** Seeking takes file time, so the range and the element speak the same units. */
  const seek = (fileSeconds: number): void => {
    if (player.current === null || span === null) return;
    const atFile = episodeClock(span.from, span.to, fileSeconds).at;
    player.current.currentTime = atFile;
    setAt(atFile - span.from);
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
          const wanted = (span?.from ?? 0) + (props.startAt ?? 0);
          event.currentTarget.currentTime = episodeClock(span?.from ?? null, span?.to ?? null, wanted).at;
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(event) => {
          const element = event.currentTarget;
          if (span === null) return;
          if (element.currentTime >= span.to) {
            element.pause();
            element.currentTime = span.to;
          }
          if (element.currentTime < span.from) element.currentTime = span.from;
          const shown = episodeClock(span.from, span.to, element.currentTime);
          setAt(shown.at - span.from);
          props.onTime?.(shown.at - span.from);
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
            <input
              type="range"
              aria-label="Time in the episode"
              min={clock.start}
              max={Math.max(clock.end, clock.start + 0.1)}
              step={0.05}
              value={clock.at}
              data-episode-clock-range={clock.label}
              onChange={(event) => seek(Number(event.target.value))}
            />
            <span className="recording-frame-time" data-episode-clock={clock.label} data-episode-clock-fraction={clock.fraction.toFixed(3)} data-episode-frame={frame ?? ''}>
              {frame === null
                ? `${formatClock(at)} / ${clock.label}`
                : `frame ${frame} · ${formatClock(at)} / ${clock.label}`}
            </span>
            <button type="button" className="recording-play" data-camera-freeze="" disabled={checking} title="Read one frame per second from a detached copy of this file and report runs of identical frames; a sample, not every frame" onClick={checkFreeze}>
              {checking ? 'Checking…' : 'Check for frozen video'}
            </button>
            {freeze === null ? null : (
              <span className="recording-frame-time" data-camera-freeze-reading={freeze.runs.length} role="status">
                {freeze.sentence}
              </span>
            )}
          </>
        )}
      </figcaption>
    </figure>
  );
}
