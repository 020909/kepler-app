import { useEffect, useMemo, useRef, useState, type JSX } from 'react';
import type { NearestCandidate } from '../../../../main/attribution/nearest.ts';
import { EpisodeVideos, RecordingFrame } from '../episode/RecordingFrame';
import './synced-replay.css';

/**
 * A3's side-by-side replay: the suspect rollout and its closest demonstration, on one clock.
 *
 * The comparison is not frame-aligned: a 161-frame rollout and a 157-frame demo are resampled to
 * the same 64 points, and the shared scrubber moves both to the same fraction of their own episode.
 * Both panes are the episodes' real cameras (when the folder has them), and the plot is the aligned
 * state/action paths that produced the distance — the suspect solid, the demo dashed, with the
 * divergence band between the most different dimension. Nothing here is a model or a render; it is
 * the data a person can check.
 */
export function SyncedReplay(props: {
  readonly root: string;
  readonly queryEpisode: number;
  readonly candidate: NearestCandidate;
  readonly codebaseVersion?: string;
}): JSX.Element {
  const { candidate } = props;
  const [progress, setProgress] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [queryCamera, setQueryCamera] = useState<number | null>(null);
  const [demoCamera, setDemoCamera] = useState<number | null>(null);
  const timer = useRef<number | null>(null);
  /** Normalised time is the only shared unit two episodes of different lengths have. */
  const querySeconds = progress * candidate.querySeconds;
  const demoSeconds = progress * candidate.demoSeconds;
  const lerobot = props.codebaseVersion?.startsWith('lerobot') === true;
  const queryFrame = Math.round(progress * Math.max(0, candidate.queryFrames - 1));
  const demoFrame = Math.round(progress * Math.max(0, candidate.demoFrames - 1));

  useEffect(() => {
    if (!playing) return undefined;
    timer.current = window.setInterval(() => {
      setProgress((previous) => {
        const next = previous + 0.01;
        if (next >= 1) {
          setPlaying(false);
          return 1;
        }
        return next;
      });
    }, 120);
    return () => {
      if (timer.current !== null) window.clearInterval(timer.current);
    };
  }, [playing]);

  const dimensions = useMemo(() => {
    const order = candidate.deltas.map((delta, dimension) => ({ dimension, weight: Math.abs(delta) })).sort((a, b) => b.weight - a.weight);
    return order.slice(0, 3).map((entry) => entry.dimension);
  }, [candidate.deltas]);

  /** The plot's bounds are over both paths, so one axis is honest for the pair. */
  const bounds = useMemo(() => {
    if (dimensions.length === 0) return null;
    return dimensions.map((dimension) => {
      let low = Number.POSITIVE_INFINITY;
      let high = Number.NEGATIVE_INFINITY;
      for (const row of [...candidate.queryPath, ...candidate.demoPath]) {
        const value = row[dimension] ?? 0;
        low = Math.min(low, value);
        high = Math.max(high, value);
      }
      return { low, high: high - low < 1e-9 ? low + 1 : high };
    });
  }, [candidate.demoPath, candidate.queryPath, dimensions]);

  const W = 640;
  const H = 168;
  const plot = (path: readonly (readonly number[])[], dimension: number, row: { low: number; high: number }): string =>
    path
      .map((values, index) => {
        const x = (index / Math.max(1, path.length - 1)) * W;
        const y = H - 8 - (((values[dimension] ?? 0) - row.low) / (row.high - row.low)) * (H - 16);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  const band = (): string | null => {
    if (bounds === null || candidate.queryPath.length === 0) return null;
    const dimension = dimensions[0]!;
    const row = bounds[0]!;
    const up = candidate.queryPath.map((values, index) => {
      const x = (index / Math.max(1, candidate.queryPath.length - 1)) * W;
      const y = H - 8 - (((values[dimension] ?? 0) - row.low) / (row.high - row.low)) * (H - 16);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    const down = [...candidate.demoPath].reverse().map((values, reverseIndex) => {
      const index = candidate.demoPath.length - 1 - reverseIndex;
      const x = (index / Math.max(1, candidate.demoPath.length - 1)) * W;
      const y = H - 8 - (((values[dimension] ?? 0) - row.low) / (row.high - row.low)) * (H - 16);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    return [...up, ...down].join(' ');
  };
  const bandPoints = band();
  const head = progress * W;

  return (
    <section className="synced-replay" data-synced-replay={candidate.episode} aria-label={`Episode ${props.queryEpisode} against episode ${candidate.episode}`}>
      <div className="synced-head">
        <h3 className="data-heading">Side by side</h3>
        <p className="synced-sub" data-synced-sub>
          {`The suspect on the left, episode ${candidate.episode} on the right · same fraction of each episode, resampled to ${candidate.points} points, not frame-aligned`}
        </p>
      </div>
      <div className="synced-panes">
        <div className="synced-pane" data-synced-pane="query">
          <p className="synced-label" title={`episode ${props.queryEpisode}`}>
            <span>{`Episode ${props.queryEpisode} · suspect`}</span>
            <span className="synced-frame mono">{`frame ${String(queryFrame)} of ${String(Math.max(0, candidate.queryFrames - 1))}`}</span>
          </p>
          {lerobot ? (
            <EpisodeVideos
              root={props.root}
              episode={props.queryEpisode}
              atSeconds={querySeconds}
              fps={candidate.querySeconds > 0 ? candidate.queryFrames / candidate.querySeconds : 0}
              frames={candidate.queryFrames}
              onCount={setQueryCamera}
            />
          ) : (
            <RecordingFrame root={props.root} episode={props.queryEpisode} seconds={candidate.querySeconds} atSeconds={querySeconds} />
          )}
          {queryCamera === 0 ? <p className="synced-none">This episode records no camera.</p> : null}
        </div>
        <div className="synced-pane" data-synced-pane="demo">
          <p className="synced-label" title={`episode ${candidate.episode}`}>
            <span>{`Episode ${candidate.episode} · closest demo`}</span>
            <span className="synced-frame mono">{`frame ${String(demoFrame)} of ${String(Math.max(0, candidate.demoFrames - 1))}`}</span>
          </p>
          {lerobot ? (
            <EpisodeVideos
              root={props.root}
              episode={candidate.episode}
              atSeconds={demoSeconds}
              fps={candidate.demoSeconds > 0 ? candidate.demoFrames / candidate.demoSeconds : 0}
              frames={candidate.demoFrames}
              onCount={setDemoCamera}
            />
          ) : (
            <RecordingFrame root={props.root} episode={candidate.episode} seconds={candidate.demoSeconds} atSeconds={demoSeconds} />
          )}
          {demoCamera === 0 ? <p className="synced-none">This episode records no camera.</p> : null}
        </div>
      </div>
      <div className="synced-transport">
        <button type="button" className="data-action" data-synced-play onClick={() => setPlaying(!playing)}>
          {playing ? 'Pause both' : 'Play both'}
        </button>
        <input
          type="range"
          className="synced-scrub"
          min={0}
          max={1}
          step={0.005}
          value={progress}
          data-synced-scrub
          aria-label="Shared progress through both episodes"
          onChange={(event) => {
            setPlaying(false);
            setProgress(Number(event.target.value));
          }}
        />
        <span className="synced-time mono" data-synced-time>
          {`${querySeconds.toFixed(2)} s · ${demoSeconds.toFixed(2)} s`}
        </span>
      </div>
      {bounds === null ? null : (
        <figure className="synced-plot" data-synced-plot={dimensions.join(',')}>
          {/* The dimension names sit outside the SVG so a line can never run through a label. */}
          <div className="synced-dims" data-synced-dims aria-hidden="true">
            {dimensions.map((dimension) => <span className="synced-dim-chip mono" key={dimension}>{`d${dimension}`}</span>)}
          </div>
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Aligned joint and action paths for the suspect and the closest demo">
            {bandPoints === null ? null : <polygon className="synced-band" points={bandPoints} />}
            {dimensions.map((dimension, row) => (
              <g key={dimension}>
                <polyline className="synced-query" points={plot(candidate.queryPath, dimension, bounds[row]!)} />
                <polyline className="synced-demo" points={plot(candidate.demoPath, dimension, bounds[row]!)} />
              </g>
            ))}
            <line className="synced-scrub-head" x1={head} x2={head} y1={0} y2={H} />
          </svg>
          <figcaption>
            Solid: the suspect. Dashed: the closest demo. The shaded band is the most different dimension. Paths are resampled, so the two frame numbers need not match.
          </figcaption>
        </figure>
      )}
      <p className="synced-sentence" data-synced-sentence>
        {`${candidate.distance.toFixed(3)} rmse · ${candidate.sameLength ? 'same frame count' : `resampled to ${candidate.points} points`} · the top dimensions differ by ${dimensions.map((dimension) => `d${dimension}`).join(', ') || 'nothing measurable'}.`}
      </p>
    </section>
  );
}
