import { useMemo, useState, type JSX } from 'react';
import type { Embodiment, Quaternion } from '../../../../shared/embodiment/types.ts';
import type { SimulateResult } from '../../../../shared/mujoco.ts';
import { refusalSentence } from '../../../../shared/refusal.ts';
import { resolveObject, selectObject, useSelectedObject } from '@renderer/design/object-selection';
import {
  detailOf,
  nodeId,
  physicsSettings,
  sceneTree,
  sourceOf,
  validateModel,
  type SceneNode,
} from './worlds';
import './worlds.css';

export interface WorldsSurfaceProps {
  /** The model the scene is read from, or null when nothing has been read. */
  readonly embodiment: Embodiment | null;
  /** The file the scene came from, when the caller knows it. */
  readonly modelFile?: string | null;
  /** The engine this build runs, named rather than assumed by the surface. */
  readonly engine?: string;
  /**
   * The diagnostic run. A build with no simulator draws the button and says why it cannot run,
   * rather than hiding it — a missing action is indistinguishable from one nobody built.
   */
  readonly onSimulate?: (request: { readonly id: string }) => Promise<SimulateResult>;
  /** What to do about an empty scene. Inert in a test or a preview, drawn and pressable in the app. */
  readonly onOpenFolder?: () => void;
}

/**
 * The scene: what the model is made of, what one object in it is, and what a run would say.
 *
 * Three panes over one selection. The tree is the model's own hierarchy, the plate is the link
 * frames projected from the source, and the inspector answers about whichever object is selected —
 * and all three read the window's single selection (`design/object-selection.ts`), so a click in the
 * plate moves the tree, the inspector and the sentence the agent would carry. Nothing here is a
 * render: the plate is drawn from the model's transforms, and it says so.
 *
 * The physics settings are the half of this surface that can lie most easily. A timestep is a
 * simulator fact that MuJoCo reports when it loads a model, so before a load the row is `unknown`
 * with the sentence naming what would decide it, and no default is written in its place.
 */
export function WorldsSurface({ embodiment, modelFile = null, engine = 'MuJoCo', onSimulate, onOpenFolder }: WorldsSurfaceProps): JSX.Element {
  const nodes = useMemo<readonly SceneNode[]>(() => (embodiment === null ? [] : sceneTree(embodiment)), [embodiment]);
  const selected = useSelectedObject();
  const [validated, setValidated] = useState<readonly ReturnType<typeof validateModel>[number][] | null>(null);
  const [checkedAt, setCheckedAt] = useState(0);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<SimulateResult | null>(null);

  const findings = useMemo(() => (embodiment === null ? [] : validateModel(embodiment)), [embodiment, checkedAt]);
  /**
   * The model, as the window's shared selection resolves it.
   *
   * `resolveObject` is the one place a selection becomes a tree path, detail rows and the sentence
   * the agent carries, so the scene hands it the model rather than describing the object a second
   * way. A link's source is its `file:line`, which is what makes the agent's sentence checkable.
   */
  const index = useMemo(() => {
    if (embodiment === null) return {};
    const cite = (provenance: Embodiment['provenance']): string => {
      const line = 'line' in provenance ? provenance.line : null;
      return provenance.file === null ? 'not stated' : `${provenance.file}:${line ?? '\u2014'}`;
    };
    return {
      links: embodiment.links.map((link) => ({
        id: link.name,
        parent: embodiment.joints.find((joint) => joint.child === link.name)?.parent ?? embodiment.rootFrame,
        massKg: link.inertial?.mass ?? null,
        source: cite(link.provenance),
      })),
      joints: embodiment.joints.map((joint) => ({
        id: joint.name,
        parent: joint.parent,
        type: joint.kind,
        lower: joint.limits?.lower ?? null,
        upper: joint.limits?.upper ?? null,
        unit: joint.kind === 'prismatic' ? 'm' : 'rad',
        source: cite(joint.provenance),
      })),
    };
  }, [embodiment]);
  // A run reports frames and contacts, not the model's step size, so a load is the only thing that
  // can fill those rows and nothing here has loaded one yet.
  const settings = useMemo(() => physicsSettings({ engine, modelFile }), [engine, modelFile]);

  if (embodiment === null) {
    return (
      <section className="worlds" data-worlds-state="empty" aria-labelledby="worlds-title">
        <h2 className="worlds-title" id="worlds-title">
          Scene
        </h2>
        <p className="worlds-empty" data-worlds-empty>
          No scene has been read, so there is no tree to show. A folder holding a URDF or an MJCF is
          what fills this: the report names the file it would read.
        </p>
        <button type="button" className="worlds-action" data-worlds-action="open-folder" onClick={() => onOpenFolder?.()}>
          Open a folder
        </button>
      </section>
    );
  }

  const selectedId = selected === null ? null : nodeId(selected.kind === 'joint' ? 'joint' : 'link', selected.id);
  const node = nodes.find((candidate) => candidate.id === selectedId) ?? null;
  const rows = detailOf(embodiment, selectedId);
  const where = node === null ? null : sourceOf(node);
  const context = selected === null ? null : resolveObject(selected, index).agentContext;

  const choose = (id: string): void => {
    const cut = id.indexOf(':');
    const kind = id.slice(0, cut);
    const name = id.slice(cut + 1);
    selectObject({ kind: kind === 'joint' ? 'joint' : 'link', id: name });
  };

  const plate = plateGeometry(embodiment);

  const run = (): void => {
    if (onSimulate === undefined) return;
    setRunning(true);
    void onSimulate({ id: embodiment.id })
      .then((answer) => setResult(answer))
      .catch((error: unknown) => setResult({ ok: false, code: 'WORKER_CRASHED', sentence: refusalSentence(error) }))
      .finally(() => setRunning(false));
  };

  return (
    <section className="worlds" data-worlds-state="ready" aria-labelledby="worlds-title" data-worlds-model={embodiment.id}>
      <header className="worlds-head">
        <h2 className="worlds-title" id="worlds-title">
          Scene
        </h2>
        <p className="worlds-scope" data-worlds-scope>
          {`${embodiment.name} · ${embodiment.kind} · ${embodiment.links.length} links · ${embodiment.joints.length} joints · `}
          <span data-worlds-source={modelFile ?? 'builtin'}>{modelFile ?? provenanceOf(embodiment)}</span>
        </p>
      </header>

      <div className="worlds-body">
        <nav className="worlds-tree" aria-label="Scene tree" data-scene-tree={nodes.length}>
          {nodes.map((entry) => (
            <button
              key={entry.id}
              type="button"
              className="worlds-node"
              style={{ paddingLeft: `calc(var(--space-4) + ${entry.depth} * var(--space-8))` }}
              aria-pressed={entry.id === selectedId}
              data-scene-node={entry.id}
              data-scene-kind={entry.kind}
              title={sourceOf(entry).file === null ? undefined : `${sourceOf(entry).file}:${sourceOf(entry).line ?? '?'}`}
              onClick={() => choose(entry.id)}
            >
              {entry.name}
            </button>
          ))}
        </nav>

        {/* The plate: the model's link frames at zero pose, on the vertical plane, drawn rather than rendered. */}
        <figure className="worlds-plate" data-worlds-plate={plate.nodes.length}>
          <svg viewBox="0 0 100 100" role="img" aria-label="Link frames at the zero pose, projected">
            {plate.edges.map((edge) => (
              <line key={`${edge.from}->${edge.to}`} x1={edge.x1} y1={edge.y1} x2={edge.x2} y2={edge.y2} className="worlds-edge" />
            ))}
            {plate.nodes.map((point) => (
              <g key={point.id} className="worlds-plate-node" data-plate-node={point.id} onClick={() => choose(point.id)}>
                <circle
                  cx={point.x}
                  cy={point.y}
                  r={point.id === selectedId ? 3.2 : 2}
                  className={point.id === selectedId ? 'worlds-dot worlds-dot-selected' : 'worlds-dot'}
                  data-plate-selected={point.id === selectedId ? 'true' : 'false'}
                />
                <title>{point.id}</title>
              </g>
            ))}
          </svg>
          <figcaption className="worlds-plate-note">
            link frames at the zero pose, projected vertically · drawn from the model's transforms, not rendered
          </figcaption>
        </figure>

        <aside className="worlds-inspector" aria-label="Selected object" data-worlds-selection={selectedId ?? 'none'}>
          {node === null ? (
            <p className="worlds-none">Choose a link or a joint. Every value here names the line it was read from.</p>
          ) : (
            <>
              <p className="worlds-object" data-worlds-object={node.id}>
                <span className="worlds-object-name">{node.name}</span>
                <span className="worlds-object-kind">{node.kind}</span>
              </p>
              <dl className="worlds-rows">
                {rows.map((row) => (
                  <div className="worlds-row" key={row.key} data-worlds-row={row.key}>
                    <dt>{row.key}</dt>
                    <dd>{row.value}</dd>
                  </div>
                ))}
              </dl>
              <p className="worlds-source mono" data-worlds-line={where?.file === null ? 'none' : `${where?.file}:${where?.line ?? ''}`}>
                {where === null
                  ? ''
                  : where.file === null
                    ? where.sentence
                    : `${where.file}:${where.line ?? '\u2014'} · ${where.sentence}`}
              </p>
            </>
          )}
        </aside>
      </div>

      <dl className="worlds-settings" aria-label="Physics settings">
        {settings.map((setting) => (
          <div className="worlds-setting" key={setting.name} data-worlds-setting={setting.name} data-setting-state={setting.state}>
            <dt>{setting.name}</dt>
            <dd>{setting.value ?? <span className="worlds-unknown">unknown</span>}</dd>
            <p className="worlds-setting-why">{setting.sentence}</p>
          </div>
        ))}
      </dl>

      <div className="worlds-checks" data-worlds-findings={findings.length}>
        <p className="worlds-checks-line" data-worlds-validated={checkedAt}>
          {validated === null
            ? `${findings.length} finding${findings.length === 1 ? '' : 's'} from a static read · no run has started`
            : `checked again · ${validated.length} finding${validated.length === 1 ? '' : 's'}`}
        </p>
        {findings.length === 0 ? (
          <p className="worlds-none">Nothing static to report: every joint names a range, every moving link names a mass.</p>
        ) : (
          <ul className="worlds-finding-list">
            {findings.slice(0, 8).map((finding, index) => (
              <li key={`${finding.code}-${index}`} className="worlds-finding" data-scene-finding={finding.code}>
                <span className="worlds-finding-code mono">{finding.code}</span>
                <span className="worlds-finding-sentence">{finding.sentence}</span>
                {finding.file === null ? null : (
                  <span className="worlds-finding-source mono">{`${finding.file}:${finding.line ?? '\u2014'}`}</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="worlds-actions">
        <button
          type="button"
          className="worlds-action"
          data-worlds-action="validate"
          onClick={() => {
            setValidated(validateModel(embodiment));
            setCheckedAt((count) => count + 1);
          }}
        >
          {validated === null ? 'Validate' : `Validated · ${validated.length}`}
        </button>
        <button
          type="button"
          className="worlds-action worlds-action-primary"
          data-worlds-action="simulate"
          disabled={onSimulate === undefined || running}
          title={onSimulate === undefined ? 'this build exposes no simulator, so nothing would run' : 'step this model for ten seconds and report what it did'}
          onClick={run}
        >
          {running ? 'Simulating…' : 'Simulate 10 s'}
        </button>
      </div>

      {result === null ? null : (
        <p className="worlds-result mono" role="status" data-worlds-result={result.ok ? 'ok' : 'failed'}>
          {result.ok
            ? `${result.frames} frames · ${result.contacts} contacts · ${result.hash.slice(0, 12)} · ${result.ms} ms · simulation only`
            : `${result.code}: ${result.sentence}`}
        </p>
      )}

      <p className="worlds-context" data-agent-context={context ?? 'none'}>
        {context === null ? 'The agent would carry no object from this surface.' : `The agent carries ${context}.`}
      </p>
    </section>
  );
}

/** The model's own provenance line, for a built-in that came with no file argument. */
function provenanceOf(embodiment: Embodiment): string {
  const { source, file } = embodiment.provenance;
  return `${file} · ${source}`;
}

interface PlatePoint {
  readonly id: string;
  readonly x: number;
  readonly y: number;
}

/**
 * The plate's geometry: each link's frame at the zero pose, accumulated down the chain.
 *
 * Rotation is composed from the joint's zero-origin transform, so a chain that turns a corner is
 * drawn turning it. A translation-only sketch would put two links in the same place on a real arm and
 * read as a model with fewer parts than it has.
 */
function plateGeometry(embodiment: Embodiment): { readonly nodes: readonly PlatePoint[]; readonly edges: readonly { readonly from: string; readonly to: string; readonly x1: number; readonly y1: number; readonly x2: number; readonly y2: number }[] } {
  const positions = new Map<string, readonly [number, number, number]>();
  const identityFrame: Frame = { at: [0, 0, 0], r: identity3() };
  const stack: { readonly name: string; readonly frame: Frame }[] = [
    { name: embodiment.rootFrame, frame: identityFrame },
  ];
  const placed = new Set<string>();
  while (stack.length > 0) {
    const next = stack.pop()!;
    if (placed.has(next.name)) continue;
    placed.add(next.name);
    positions.set(next.name, next.frame.at);
    for (const joint of embodiment.joints) {
      if (joint.parent !== next.name || placed.has(joint.child)) continue;
      stack.push({
        name: joint.child,
        frame: {
          at: add3(next.frame.at, rotate3(next.frame.r, joint.origin.translation)),
          r: multiply3(next.frame.r, quaternionMatrix(joint.origin.rotation)),
        },
      });
    }
  }
  for (const link of embodiment.links) if (!positions.has(link.name)) positions.set(link.name, [0, 0, 0]);

  const points = [...positions.entries()];
  const xs = points.map(([, at]) => at[0]);
  const ys = points.map(([, at]) => at[2]);
  const lowX = Math.min(...xs, 0);
  const highX = Math.max(...xs, 0.001);
  const lowY = Math.min(...ys, 0);
  const highY = Math.max(...ys, 0.001);
  const spanX = highX - lowX === 0 ? 1 : highX - lowX;
  const spanY = highY - lowY === 0 ? 1 : highY - lowY;
  const scale = 80 / Math.max(spanX, spanY);
  const project = (at: readonly [number, number, number]): readonly [number, number] => [
    10 + (at[0] - lowX) * scale,
    90 - (at[2] - lowY) * scale,
  ];

  const nodePoints: PlatePoint[] = points.map(([name, at]) => {
    const [x, y] = project(at);
    return { id: nodeId('link', name), x, y };
  });
  const edges = embodiment.joints.map((joint) => {
    const from = positions.get(joint.parent) ?? [0, 0, 0];
    const to = positions.get(joint.child) ?? [0, 0, 0];
    const [x1, y1] = project(from);
    const [x2, y2] = project(to as readonly [number, number, number]);
    return { from: joint.parent, to: joint.child, x1, y1, x2, y2 };
  });
  return { nodes: nodePoints, edges };
}

interface Frame {
  readonly at: readonly [number, number, number];
  /** A row-major 3 by 3 rotation. */
  readonly r: readonly [number, number, number, number, number, number, number, number, number];
}

function identity3(): Frame['r'] {
  return [1, 0, 0, 0, 1, 0, 0, 0, 1];
}

function quaternionMatrix(rotation: Quaternion): Frame['r'] {
  const { x, y, z, w } = rotation;
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
    2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y),
  ];
}

function multiply3(a: Frame['r'], b: Frame['r']): Frame['r'] {
  const out = new Array<number>(9).fill(0);
  for (let row = 0; row < 3; row += 1) {
    for (let column = 0; column < 3; column += 1) {
      let sum = 0;
      for (let k = 0; k < 3; k += 1) sum += (a[row * 3 + k] as number) * (b[k * 3 + column] as number);
      out[row * 3 + column] = sum;
    }
  }
  return out as unknown as Frame['r'];
}

function rotate3(r: Frame['r'], v: readonly [number, number, number]): readonly [number, number, number] {
  return [
    (r[0] as number) * v[0] + (r[1] as number) * v[1] + (r[2] as number) * v[2],
    (r[3] as number) * v[0] + (r[4] as number) * v[1] + (r[5] as number) * v[2],
    (r[6] as number) * v[0] + (r[7] as number) * v[1] + (r[8] as number) * v[2],
  ];
}

function add3(a: readonly [number, number, number], b: readonly [number, number, number]): readonly [number, number, number] {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}
