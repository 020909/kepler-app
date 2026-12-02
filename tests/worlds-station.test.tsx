// @vitest-environment jsdom
/**
 * The scene surface: a tree, a plate and an inspector over one selection.
 *
 * The model used here is parsed from MJCF text rather than taken from a built-in, because the claim
 * this test is really about is provenance: a click on a link has to show the file *and the line* the
 * link was read from, and a built-in names line 1 for every object. The fixture below is hand written,
 * so the line numbers asserted at the end are counted from the string rather than produced by the
 * parser.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseMjcf } from '../src/shared/embodiment/from-mjcf.ts';
import { SO101_EMBODIMENT } from '../src/shared/embodiment/so101.ts';
import { WorldsSurface } from '../src/renderer/src/stations/worlds/WorldsSurface.tsx';
import { clearSelection } from '../src/renderer/src/design/object-selection.ts';
import { physicsSettings, sceneTree, validateModel } from '../src/renderer/src/stations/worlds/worlds.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Line 1 is blank on purpose: `base_link` is on line 4, `elbow` on line 8. */
const SOURCE = `
<mujoco model="probe-bot">
  <worldbody>
    <body name="base_link" pos="0 0 0.1">
      <geom name="base_box" type="box" size="0.05 0.1 0.15"/>
      <inertial pos="0 0 0.05" mass="1.2"/>
      <body name="forearm" pos="0 0 0.1">
        <joint name="elbow" type="hinge" axis="0 0 1"/>
        <geom name="arm_mesh" type="box" size="0.02 0.02 0.1"/>
      </body>
    </body>
  </worldbody>
</mujoco>
`;

const MODEL = parseMjcf({ file: 'probe.xml', text: SOURCE }).embodiment;

describe('the scene surface', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    clearSelection();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    clearSelection();
    delete (window as unknown as { kepler?: unknown }).kepler;
  });

  it('states an empty scene rather than drawing one', async () => {
    await act(async () => root.render(<WorldsSurface embodiment={null} />));
    expect(container.querySelector('[data-worlds-state="empty"]')).not.toBeNull();
    expect(container.textContent).toContain('No scene has been read');
    expect(container.querySelector('[data-scene-tree]')).toBeNull();
  });

  it('draws the model tree, one node per link and joint', async () => {
    await act(async () => root.render(<WorldsSurface embodiment={MODEL} modelFile="probe.xml" />));
    const ids = [...container.querySelectorAll('[data-scene-node]')].map((node) => node.getAttribute('data-scene-node'));
    expect(ids).toEqual(['link:world', 'joint:base_link_fixed', 'link:base_link', 'joint:elbow', 'link:forearm']);
    expect(container.querySelector('[data-worlds-scope]')?.textContent).toContain('3 links');
    expect(container.querySelector('[data-worlds-scope]')?.textContent).toContain('2 joints');
  });

  it('shows a link its file and the line it was read from', async () => {
    await act(async () => root.render(<WorldsSurface embodiment={MODEL} modelFile="probe.xml" />));
    expect(container.querySelector('[data-worlds-selection]')?.getAttribute('data-worlds-selection')).toBe('none');

    await act(async () => (container.querySelector('[data-scene-node="link:base_link"]') as HTMLButtonElement).click());
    const line = container.querySelector('[data-worlds-line]');
    expect(line?.getAttribute('data-worlds-line')).toBe('probe.xml:4');
    expect(line?.textContent).toContain('probe.xml:4');
    // The properties the step names: mass, shapes, and where the frame sits.
    const rows = [...container.querySelectorAll('[data-worlds-row]')].map((row) => row.getAttribute('data-worlds-row'));
    expect(rows).toEqual(['kind', 'transform', 'mass', 'centre of mass', 'shapes']);

    await act(async () => (container.querySelector('[data-scene-node="joint:elbow"]') as HTMLButtonElement).click());
    expect(container.querySelector('[data-worlds-line]')?.getAttribute('data-worlds-line')).toBe('probe.xml:8');
    const jointRows = [...container.querySelectorAll('[data-worlds-row]')].map((row) => row.getAttribute('data-worlds-row'));
    expect(jointRows).toContain('limits');
    expect(jointRows).toContain('axis');
  });

  it('moves the tree, the inspector and the agent context from one click on the plate', async () => {
    await act(async () => root.render(<WorldsSurface embodiment={MODEL} modelFile="probe.xml" />));
    const before = container.querySelector('[data-agent-context]')?.getAttribute('data-agent-context');
    expect(before).toBe('none');

    const dot = container.querySelector('[data-plate-node="link:forearm"]');
    expect(dot, 'the plate draws every link frame').not.toBeNull();
    await act(async () => (dot as SVGGElement).dispatchEvent(new MouseEvent('click', { bubbles: true })));

    // One click, three readings of one id.
    expect(container.querySelector('[data-scene-node="link:forearm"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelector('[data-worlds-object]')?.getAttribute('data-worlds-object')).toBe('link:forearm');
    expect(container.querySelector('[data-agent-context]')?.getAttribute('data-agent-context')).toBe('the link base_link/forearm (link:forearm)');
  });

  it('says which physics settings nothing has decided yet', async () => {
    await act(async () => root.render(<WorldsSurface embodiment={MODEL} modelFile="probe.xml" engine="MuJoCo" />));
    const states = [...container.querySelectorAll('[data-worlds-setting]')].map((setting) => [
      setting.getAttribute('data-worlds-setting'),
      setting.getAttribute('data-setting-state'),
    ]);
    expect(states).toEqual([
      ['engine', 'measured'],
      ['model', 'measured'],
      ['timestep', 'unknown'],
      ['integrator', 'unknown'],
      ['solver', 'unknown'],
    ]);
    // An unknown row names what would decide it rather than leaving a blank.
    const timestep = container.querySelector('[data-worlds-setting="timestep"]');
    expect(timestep?.textContent).toContain('unknown');
    expect(timestep?.textContent).toContain('loads a model');
  });

  it('validates statically and reports what a model cannot do', async () => {
    await act(async () => root.render(<WorldsSurface embodiment={MODEL} modelFile="probe.xml" />));
    const codes = [...container.querySelectorAll('[data-scene-finding]')].map((finding) => finding.getAttribute('data-scene-finding'));
    // A hinge with no range cannot be clamped, and this model declares no sensor at all.
    expect(codes).toContain('JOINT_WITHOUT_LIMITS');
    expect(codes).toContain('NO_SENSOR');
    await act(async () => (container.querySelector('[data-worlds-action="validate"]') as HTMLButtonElement).click());
    expect(container.querySelector('[data-worlds-validated]')?.textContent).toContain('checked again');
  });

  it('runs the diagnostic when the build exposes a simulator, and says so when it does not', async () => {
    await act(async () => root.render(<WorldsSurface embodiment={MODEL} />));
    const inert = container.querySelector('[data-worlds-action="simulate"]') as HTMLButtonElement;
    expect(inert.disabled).toBe(true);
    expect(inert.getAttribute('title')).toContain('no simulator');

    const onSimulate = vi.fn(async () => ({
      ok: true as const,
      id: 'probe',
      frames: 500,
      contacts: 12,
      hash: 'abcdef0123456789',
      ms: 410,
      steps: 500,
      rate: 1.2,
      logPath: '/tmp/run.jsonl',
      logBytes: 2048,
      truncated: false,
      finalQpos: [0],
      tool: [0, 0, 0],
      trace: {} as never,
      findings: [],
      sentence: '500 frames in 410 ms',
    }));
    await act(async () => root.render(<WorldsSurface embodiment={MODEL} onSimulate={onSimulate} />));
    await act(async () => (container.querySelector('[data-worlds-action="simulate"]') as HTMLButtonElement).click());
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(onSimulate).toHaveBeenCalledWith({ id: MODEL.id });
    const result = container.querySelector('[data-worlds-result]');
    expect(result?.getAttribute('data-worlds-result')).toBe('ok');
    expect(result?.textContent).toContain('500 frames');
    expect(result?.textContent).toContain('simulation only');
  });
});

describe('the scene tree and its checks', () => {
  it('walks a built-in model without repeating a link', () => {
    const tree = sceneTree(SO101_EMBODIMENT);
    const links = tree.filter((node) => node.kind === 'link').map((node) => node.name);
    expect(new Set(links).size).toBe(links.length);
    expect(links.length).toBe(SO101_EMBODIMENT.links.length);
    // The root is first and hangs from nothing.
    expect(tree[0]?.name).toBe(SO101_EMBODIMENT.rootFrame);
    expect(tree[0]?.parent).toBeNull();
  });

  it('cannot call a setting measured that nothing measured', () => {
    const rows = physicsSettings({ engine: 'MuJoCo', modelFile: null });
    expect(rows.filter((row) => row.state === 'measured').map((row) => row.name)).toEqual(['engine']);
    expect(rows.every((row) => row.sentence.length > 0)).toBe(true);
  });

  it('reports an unactuated joint as a state rather than an action', () => {
    const codes = validateModel(SO101_EMBODIMENT).map((finding) => finding.code);
    // The SO-101 declares every joint driven and names a range for each; whatever it reports names a
    // shape of problem, and the codes are all from the check's own vocabulary.
    for (const code of codes) expect(['JOINT_WITHOUT_LIMITS', 'JOINT_NOT_ACTUATED', 'LINK_WITHOUT_INERTIA', 'UNSUPPORTED_FEATURE', 'NO_SENSOR']).toContain(code);
  });
});
