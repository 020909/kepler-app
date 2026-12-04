import { useEffect, useMemo, useState, type JSX } from 'react';
import type { EpisodeSignal } from '../../../../main/data/quality.ts';

/**
 * The recorded joints and actions of one episode, under its video (K31, M2).
 *
 * Before K31 Visualise had no plot and its 3D arm played a scripted pose; this draws what the
 * dataset holds: every state dimension as a line, every action dimension dashed, each normalised to
 * its own range so a gripper and a shoulder share one height, and a playhead at the current second.
 * An SVG polyline per dimension: no chart library for a few hundred points.
 */

const WIDTH = 896;
const HEIGHT = 120;

function lines(rows: readonly (readonly number[])[]): string[] {
  const width = rows[0]?.length ?? 0;
  const out: string[] = [];
  for (let d = 0; d < width; d += 1) {
    let low = Number.POSITIVE_INFINITY;
    let high = Number.NEGATIVE_INFINITY;
    for (const row of rows) {
      low = Math.min(low, row[d] ?? 0);
      high = Math.max(high, row[d] ?? 0);
    }
    const span = high - low || 1;
    out.push(
      rows
        .map((row, i) => `${((i / Math.max(1, rows.length - 1)) * WIDTH).toFixed(1)},${(HEIGHT - 4 - (((row[d] ?? 0) - low) / span) * (HEIGHT - 8)).toFixed(1)}`)
        .join(' '),
    );
  }
  return out;
}

export function JointPlot(props: { readonly root: string | null; readonly episode: number | null; readonly seconds: number }): JSX.Element | null {
  const bridge = typeof window === 'undefined' ? undefined : window.kepler;
  const [signal, setSignal] = useState<EpisodeSignal | null>(null);
  useEffect(() => {
    setSignal(null);
    if (props.root === null || props.episode === null || typeof bridge?.dataEpisode !== 'function') return;
    let cancelled = false;
    const root = props.root;
    const episode = props.episode;
    /**
     * Stepping through rows (J/K held down) must not read the dataset once per row: the plot asks
     * only once the selection has rested for a moment, which is also when a person can look at it.
     */
    const timer = window.setTimeout(() => {
      void bridge
        .dataEpisode({ root, episode })
        .then((answer) => !cancelled && setSignal(answer))
        .catch(() => undefined);
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [bridge, props.root, props.episode]);
  const drawn = useMemo(() => (signal === null ? null : { states: lines(signal.states), actions: lines(signal.actions) }), [signal]);
  if (signal === null || drawn === null || signal.timestamps.length < 2) return null;
  const duration = signal.timestamps[signal.timestamps.length - 1]! - signal.timestamps[0]!;
  const x = duration <= 0 ? 0 : Math.min(1, Math.max(0, props.seconds / duration)) * WIDTH;
  return (
    <figure className="joint-plot" data-joint-plot={props.episode ?? ''}>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" role="img" aria-label={`Episode ${props.episode ?? ''}: ${drawn.states.length} recorded joints and ${drawn.actions.length} actions over ${duration.toFixed(1)} s`}>
        {drawn.states.map((points, index) => (
          <polyline key={`s${index}`} className="joint-plot-state" points={points} />
        ))}
        {drawn.actions.map((points, index) => (
          <polyline key={`a${index}`} className="joint-plot-action" points={points} />
        ))}
        <line className="joint-plot-head" x1={x} x2={x} y1={0} y2={HEIGHT} />
      </svg>
      <figcaption title="Each line is normalised to its own range. Solid: recorded state. Dashed: commanded action.">
        {`${drawn.states.length} joints · ${drawn.actions.length} actions · recorded`}
      </figcaption>
    </figure>
  );
}
