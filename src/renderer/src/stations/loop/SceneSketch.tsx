import { useMemo, type JSX } from 'react';
import { planFromSentence, type SceneObject, type ScenePlan } from '../../../../shared/scene.ts';
import './scene-sketch.css';

const SCALE = 210;
const ORIGIN: readonly [number, number] = [210, 154];

/** World metres to a top-down drawing. A plan is easier to read than a bad perspective. */
function at(x: number, y: number): readonly [number, number] {
  return [ORIGIN[0] + x * SCALE, ORIGIN[1] - y * SCALE];
}

function sizeOf(object: SceneObject): readonly [number, number] {
  return [object.size?.[0] ?? 0.1, object.size?.[1] ?? 0.1];
}

function Plot({ object }: { object: SceneObject }): JSX.Element {
  const [x, y] = object.at;
  const [w, h] = sizeOf(object);
  const [left, top] = at(x - w / 2, y + h / 2);
  return (
    <rect
      x={left}
      y={top}
      width={w * SCALE}
      height={h * SCALE}
      style={{ fill: 'var(--surface)' }}
      stroke="currentColor" strokeOpacity="0.22"
      strokeWidth="1"
    />
  );
}

function Cup({ object }: { object: SceneObject }): JSX.Element {
  const [cx, cy] = at(object.at[0], object.at[1]);
  const r = Math.max(7, (object.radius ?? 0.022) * SCALE);
  return (
    <g>
      <circle cx={cx} cy={cy} r={r + 5} style={{ fill: 'var(--ink)' }} opacity="0.08" />
      <circle cx={cx} cy={cy} r={r} style={{ fill: 'var(--ink)' }} />
      <circle cx={cx} cy={cy} r={r * 0.62} style={{ fill: 'var(--canvas)' }} opacity="0.35" />
      <line x1={cx + r + 5} y1={cy} x2={cx + r + 24} y2={cy} stroke="#7E8085" strokeWidth="1" />
      <text x={cx + r + 27} y={cy + 3} fill="#9A9CA0" fontFamily="monospace" fontSize="8" letterSpacing="0.08em">
        CUP
      </text>
    </g>
  );
}

function Dimension({
  from,
  to,
  label,
  offset = 0,
}: {
  from: readonly [number, number];
  to: readonly [number, number];
  label: string;
  offset?: number;
}): JSX.Element {
  const y = Math.min(from[1], to[1]) - 10 + offset;
  return (
    <g style={{ stroke: 'var(--focus)' }} strokeWidth="0.8" opacity="0.7">
      <line x1={from[0]} y1={y} x2={to[0]} y2={y} />
      <line x1={from[0]} y1={y - 3} x2={from[0]} y2={y + 3} />
      <line x1={to[0]} y1={y - 3} x2={to[0]} y2={y + 3} />
      <text x={(from[0] + to[0]) / 2} y={y - 4} fill="#7E8085" stroke="none" fontFamily="monospace" fontSize="7" textAnchor="middle">
        {label}
      </text>
    </g>
  );
}

function Drawing({ plan, arm }: { plan: ScenePlan; arm: string }): JSX.Element {
  const table = plan.objects.find((object) => object.id === 'table');
  const cup = plan.objects.find((object) => object.prim === 'cup');
  const drawer = plan.objects.find((object) => object.id === 'drawer');
  const others = plan.objects.filter((object) => object !== table && object !== cup && object !== drawer);
  const base = at(plan.robot.base[0], plan.robot.base[1]);
  const reach = 0.476 * SCALE;

  return (
    <>
      <g opacity="0.5">
        {Array.from({ length: 13 }, (_, index) => {
          const n = (index - 6) * 0.1;
          const a = at(-0.72, n);
          const b = at(0.72, n);
          const c = at(n, -0.54);
          const d = at(n, 0.54);
          return (
            <g key={index} stroke={n === 0 ? '#2C2E32' : '#202226'} strokeWidth="1">
              <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />
              <line x1={c[0]} y1={c[1]} x2={d[0]} y2={d[1]} />
            </g>
          );
        })}
      </g>

      <circle cx={base[0]} cy={base[1]} r={reach} fill="none" style={{ stroke: 'var(--focus)' }} strokeWidth="1" strokeDasharray="3 5" opacity="0.42" />
      <line x1={base[0]} y1={base[1]} x2={cup === undefined ? base[0] + reach : at(cup.at[0], cup.at[1])[0]} y2={cup === undefined ? base[1] : at(cup.at[0], cup.at[1])[1]} style={{ stroke: 'var(--focus)' }} strokeWidth="1" strokeDasharray="2 4" opacity="0.6" />

      {table === undefined ? null : <Plot object={table} />}
      {drawer === undefined ? null : <Plot object={drawer} />}
      {others.map((object) => (
        <Plot key={object.id} object={object} />
      ))}

      {table === undefined ? null : (
        <Dimension
          from={at(table.at[0] - (table.size?.[0] ?? 1.2) / 2, table.at[1] + (table.size?.[1] ?? 0.6) / 2)}
          to={at(table.at[0] + (table.size?.[0] ?? 1.2) / 2, table.at[1] + (table.size?.[1] ?? 0.6) / 2)}
          label={`${(table.size?.[0] ?? 1.2).toFixed(2)} m`}
        />
      )}

      <g>
        <circle cx={base[0]} cy={base[1]} r="13" style={{ fill: 'var(--surface)' }} stroke="currentColor" strokeOpacity="0.22" strokeWidth="1" />
        <circle cx={base[0]} cy={base[1]} r="3" fill="var(--focus)" />
        <line x1={base[0] - 18} y1={base[1]} x2={base[0] + 18} y2={base[1]} stroke="currentColor" strokeOpacity="0.22" strokeWidth="0.8" />
        <line x1={base[0]} y1={base[1] - 18} x2={base[0]} y2={base[1] + 18} stroke="currentColor" strokeOpacity="0.22" strokeWidth="0.8" />
      </g>

      {cup === undefined ? null : <Cup object={cup} />}
      {drawer === undefined ? null : (
        <text x={at(drawer.at[0], drawer.at[1])[0] - 16} y={at(drawer.at[0], drawer.at[1])[1] + 16} fill="#7E8085" fontFamily="monospace" fontSize="8" letterSpacing="0.08em">
          DRAWER
        </text>
      )}
      <text x={base[0] + 20} y={base[1] - 8} fill="#7E8085" fontFamily="monospace" fontSize="8" letterSpacing="0.08em">
        {arm}
      </text>

      {cup === undefined || drawer === undefined ? null : (
        <path
          d={`M ${at(cup.at[0], cup.at[1])[0]} ${at(cup.at[0], cup.at[1])[1] - 18} Q ${(at(cup.at[0], cup.at[1])[0] + at(drawer.at[0], drawer.at[1])[0]) / 2} ${Math.min(at(cup.at[0], cup.at[1])[1], at(drawer.at[0], drawer.at[1])[1]) - 70} ${at(drawer.at[0], drawer.at[1])[0]} ${at(drawer.at[0], drawer.at[1])[1] - 18}`}
          fill="none"
          style={{ stroke: 'var(--focus)' }}
          strokeWidth="1"
          strokeDasharray="2 5"
          opacity="0.55"
        />
      )}
    </>
  );
}

/**
 * The plan, drawn.
 *
 * It is a top-down schematic, not a render: the table and drawer are the resolver's boxes at
 * the metres the run will compile, the cup is its radius, and the dashed circle is the arm's
 * published reach. The caption says so, because a drawing this specific is otherwise easy to
 * mistake for evidence.
 */
/**
 * `arm` names the reach circle. It is the SO-101 only when the person said they work with the
 * simulated demos: a ROS 2 or Isaac team's Home should not open on somebody else's robot, and the
 * circle is the model's published reach either way, so "reference arm" is the truthful label for
 * a plan drawn for a team whose own arm this build does not carry.
 */
export function SceneSketch({ sentence, example = false, arm = 'reference arm' }: { sentence: string; example?: boolean; arm?: string }): JSX.Element {
  const plan = useMemo(() => {
    try {
      return planFromSentence(sentence).plan;
    } catch {
      return null;
    }
  }, [sentence]);

  if (plan === null) {
    return (
      <div className="scene-sketch scene-sketch-empty" data-scene-sketch="none">
        <p>No scene yet. A sentence that names a table, a cup, a drawer or a tray becomes one.</p>
      </div>
    );
  }

  return (
    <figure className="scene-sketch" data-scene-sketch={plan.objects.length}>
      <div className="scene-sketch-head">
        <span>{example ? 'Example plan' : 'Workspace plan'}</span>
        <span>
          {plan.objects.length} bodies · {plan.assumed.length} assumptions
        </span>
      </div>
      <svg viewBox="0 0 420 300" role="img" aria-label={`Top-down plan: ${plan.objects.map((object) => object.label).join(', ')}`}>
        <rect x="0" y="0" width="420" height="300" fill="transparent" />
        <Drawing plan={plan} arm={arm} />
      </svg>
      <figcaption>
        {example ? 'the placeholder, drawn' : 'drawn from the sentence'} · metres, top view · not a render
      </figcaption>
    </figure>
  );
}
