import { useEffect, useMemo, useState, type JSX } from 'react';
import type { EpisodeSignal } from '../../../../main/data/quality.ts';

/**
 * The recorded joints and actions of one episode, under its video (K31, M2).
 *
 * Before K31 Visualise had no plot and its 3D arm played a scripted pose; this draws what the
 * dataset holds: every state dimension as a line, every action dimension dashed, each normalised to
 * its own range so a gripper and a shoulder share one height, and a playhead at the current second.
 * An SVG polyline per dimension: no chart library for a few hundred points.
 *
 * Six joints in one stroke was six lines no one could tell apart, so each joint takes one step of a
 * neutral ramp and carries its own name at the line's end. The ramp is lightness, not hue, because
 * this product reads green, amber and red as verdicts and a coloured joint line would look like one.
 * Hovering a line or its name brings that joint forward and pushes the rest back.
 */

const WIDTH = 896;
const HEIGHT = 120;
/** The ramp is six steps; a seventh joint wraps to the first rather than disappearing. */
const RAMP = 6;
/** Room at the right for `joint 6`, so a name never sits on top of its own line. */
const PLOT_WIDTH = WIDTH - 54;
const LABEL_GAP = 10;

interface Line {
  readonly points: string;
  /** Where the line ends, so its name can sit beside it. */
  readonly endY: number;
}

function lines(rows: readonly (readonly number[])[]): Line[] {
  const width = rows[0]?.length ?? 0;
  const out: Line[] = [];
  for (let d = 0; d < width; d += 1) {
    let low = Number.POSITIVE_INFINITY;
    let high = Number.NEGATIVE_INFINITY;
    for (const row of rows) {
      low = Math.min(low, row[d] ?? 0);
      high = Math.max(high, row[d] ?? 0);
    }
    const span = high - low || 1;
    const y = (row: readonly number[]): number => HEIGHT - 4 - (((row[d] ?? 0) - low) / span) * (HEIGHT - 8);
    out.push({
      points: rows
        .map((row, i) => `${((i / Math.max(1, rows.length - 1)) * PLOT_WIDTH).toFixed(1)},${y(row).toFixed(1)}`)
        .join(' '),
      endY: y(rows[rows.length - 1] ?? []),
    });
  }
  return out;
}

/**
 * Names at the right end, pushed apart until each is legible.
 *
 * Two joints can end at the same height — a gripper at rest beside a wrist — and two names on one
 * line is one name. Sorted low to high, each is placed at least a gap below the one before it, and
 * the block is slid up if it ran off the bottom.
 */
function placeLabels(ends: readonly number[]): readonly number[] {
  const order = ends.map((y, index) => ({ y, index })).sort((a, b) => a.y - b.y);
  let floor = Number.NEGATIVE_INFINITY;
  for (const item of order) {
    item.y = Math.max(item.y, floor + LABEL_GAP, 9);
    floor = item.y;
  }
  const overflow = (order[order.length - 1]?.y ?? 0) - (HEIGHT - 4);
  const out = new Array<number>(ends.length).fill(0);
  for (const item of order) out[item.index] = item.y - Math.max(0, overflow);
  return out;
}

export function JointPlot(props: {
  readonly root: string | null;
  readonly episode: number | null;
  readonly seconds: number;
  /** Told whether the episode has joint rows to draw, so a parent can say why there is no plot. */
  readonly onLoaded?: (hasPlot: boolean) => void;
}): JSX.Element | null {
  const bridge = typeof window === 'undefined' ? undefined : window.kepler;
  const [signal, setSignal] = useState<EpisodeSignal | null>(null);
  /** The joint the pointer is on, or null; everything else steps back while it is set. */
  const [active, setActive] = useState<number | null>(null);
  useEffect(() => {
    setSignal(null);
    setActive(null);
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
        .then((answer) => {
          if (cancelled) return;
          setSignal(answer);
          props.onLoaded?.(answer !== null && answer.timestamps.length >= 2);
        })
        .catch(() => {
          if (!cancelled) props.onLoaded?.(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [bridge, props.root, props.episode]);
  const drawn = useMemo(() => (signal === null ? null : { states: lines(signal.states), actions: lines(signal.actions) }), [signal]);
  const labels = useMemo(() => (drawn === null ? [] : placeLabels(drawn.states.map((line) => line.endY))), [drawn]);
  if (signal === null || drawn === null || signal.timestamps.length < 2) return null;
  const duration = signal.timestamps[signal.timestamps.length - 1]! - signal.timestamps[0]!;
  const x = duration <= 0 ? 0 : Math.min(1, Math.max(0, props.seconds / duration)) * PLOT_WIDTH;
  const tone = (index: number): string => `var(--plot-${(index % RAMP) + 1})`;
  const step = (index: number): string => {
    if (active === null || active === index) return '';
    return ' joint-plot-dim';
  };
  return (
    <figure className="joint-plot" data-joint-plot={props.episode ?? ''} onPointerLeave={() => setActive(null)}>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label={`Episode ${props.episode ?? ''}: ${drawn.states.length} recorded joints and ${drawn.actions.length} actions over ${duration.toFixed(1)} s`}>
        {drawn.actions.map((line, index) => (
          <polyline key={`a${index}`} className={`joint-plot-action${active === null ? '' : ' joint-plot-dim'}`} points={line.points} style={{ stroke: 'var(--plot-action)' }} />
        ))}
        {drawn.states.map((line, index) => (
          <polyline
            key={`s${index}`}
            className={`joint-plot-state joint-plot-line${step(index)}`}
            data-joint={index}
            data-active={active === index ? 'yes' : undefined}
            points={line.points}
            style={{ stroke: tone(index) }}
            onPointerEnter={() => setActive(index)}
          />
        ))}
        {drawn.states.map((line, index) => (
          <text
            key={`l${index}`}
            className={`joint-plot-label${step(index)}`}
            x={PLOT_WIDTH + 6}
            y={labels[index] ?? line.endY}
            style={{ fill: tone(index) }}
            data-joint-label={index}
            onPointerEnter={() => setActive(index)}
          >
            {`joint ${index + 1}`}
          </text>
        ))}
        <line className="joint-plot-head" x1={x} x2={x} y1={0} y2={HEIGHT} />
      </svg>
      <figcaption title="Each line is normalised to its own range. Solid: recorded state. Dashed: commanded action. Hover a line or its name to bring one joint forward.">
        {`${drawn.states.length} joints · ${drawn.actions.length} actions · recorded`}
      </figcaption>
    </figure>
  );
}
