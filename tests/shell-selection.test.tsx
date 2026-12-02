// @vitest-environment jsdom
/**
 * One selection everywhere, three deep links, a focus model and a scroll position that survives a
 * round trip.
 *
 * The selection test renders two consumers, a tree and an inspector, exactly as the product does:
 * clicking one is a call into the store, and both read the same id. That is the property the step
 * is about, and it is the reason the store is outside React.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RightDock } from '../src/renderer/src/components/RightDock.tsx';
import { ScrollMemory } from '../src/renderer/src/components/ScrollMemory.tsx';
import { createFocusReturn, focusablesIn, nextStop } from '../src/renderer/src/design/focus.ts';
import { formatLink, linksIn, parseLink, routeId, routeOf } from '../src/renderer/src/design/deep-links.ts';
import {
  clearSelection,
  parseRef,
  refId,
  resolveObject,
  selectObject,
  useSelectedObject,
  type ObjectIndex,
} from '../src/renderer/src/design/object-selection.ts';
import { readOffset, restoreOffset, writeOffset } from '../src/renderer/src/design/scroll-memory.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const INDEX: ObjectIndex = {
  joints: [{ id: 'shoulder_pan', parent: 'so101', type: 'revolute', lower: -1.9, upper: 1.9, unit: 'rad', source: 'so101.urdf:41' }],
  links: [{ id: 'wrist', parent: 'so101', massKg: 0.12, source: 'so101.urdf:88' }],
  runs: [{ id: 'run-42', attempt: 'attempt-7', status: 'finished', source: 'attempts/attempt-7.json' }],
  episodes: [{ id: '12', frames: 240, source: 'episodes.jsonl:12' }],
  findings: [{ id: 'F-3', code: 'JOINT_LIMIT_UNITS', sentence: 'the elbow limit is in degrees', source: 'checks.json' }],
};

describe('one object, three readings', () => {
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
  });

  it('resolves a joint into the same object for the tree, the inspector and the agent', () => {
    const ref = { kind: 'joint' as const, id: 'shoulder_pan' };
    const resolved = resolveObject(ref, INDEX);
    expect(refId(ref)).toBe('joint:shoulder_pan');
    expect(parseRef('joint:shoulder_pan')).toEqual(ref);
    expect(resolved.treePath).toEqual(['scene', 'so101', 'shoulder_pan']);
    expect(resolved.rows.find((row) => row.label === 'range')?.value).toBe('-1.9 to 1.9 rad');
    expect(resolved.rows[0]?.source).toBe('so101.urdf:41');
    expect(resolved.agentContext).toContain('joint:shoulder_pan');
  });

  it('updates every consumer of one selection in a fixture', async () => {
    function Tree(): JSX.Element {
      const ref = useSelectedObject();
      return <p data-tree>{ref === null ? 'nothing selected' : resolveObject(ref, INDEX).treePath.join(' / ')}</p>;
    }
    function Detail(): JSX.Element {
      const ref = useSelectedObject();
      return <p data-detail>{ref === null ? 'nothing selected' : resolveObject(ref, INDEX).agentContext}</p>;
    }
    function Fixture(): JSX.Element {
      return (
        <>
          <button type="button" data-select onClick={() => selectObject({ kind: 'link', id: 'wrist' })}>select</button>
          <Tree />
          <Detail />
        </>
      );
    }

    await act(async () => root.render(<Fixture />));
    expect(container.querySelector('[data-tree]')?.textContent).toBe('nothing selected');
    await act(async () => (container.querySelector('[data-select]') as HTMLButtonElement).click());
    expect(container.querySelector('[data-tree]')?.textContent).toBe('scene / so101 / wrist');
    expect(container.querySelector('[data-detail]')?.textContent).toContain('the link so101/wrist');
  });

  it('says nothing selected rather than inventing a row for an object it does not have', () => {
    const resolved = resolveObject({ kind: 'joint', id: 'elbow' }, INDEX);
    expect(resolved.rows).toEqual([{ label: 'state', value: 'nothing selected' }]);
  });
});

describe('deep links', () => {
  it('opens a run, an episode and a finding in the right view', () => {
    const run = parseLink('kepler://run/run-42');
    const episode = parseLink('kepler://episode/12');
    const finding = parseLink('kepler://finding/F-3');
    expect(run).toEqual({ kind: 'run', id: 'run-42' });
    expect(episode).toEqual({ kind: 'episode', id: '12' });
    expect(finding).toEqual({ kind: 'finding', id: 'F-3' });

    expect(routeId(routeOf(run!))).toBe('replay/run:run-42');
    expect(routeId(routeOf(episode!))).toBe('visualise/episode:12');
    expect(routeId(routeOf(finding!))).toBe('project/finding:F-3');
  });

  it('round trips, and refuses a link it cannot read whole', () => {
    expect(formatLink({ kind: 'run', id: 'a b' })).toBe('kepler://run/a%20b');
    expect(parseLink(formatLink({ kind: 'run', id: 'a b' }))).toEqual({ kind: 'run', id: 'a b' });
    for (const bad of ['kepler://robot/1', 'kepler://run/', 'kepler://run', 'https://run/1', 'kepler://run/1?frame=2']) {
      expect(parseLink(bad), bad).toBeNull();
    }
  });

  it('finds the addresses in a sentence, punctuation and all', () => {
    const found = linksIn('see kepler://run/run-42, and kepler://finding/F-3.');
    expect(found.map((link) => link.id)).toEqual(['run-42', 'F-3']);
  });
});

describe('the focus model', () => {
  it('walks the tab stops in document order and wraps at both ends', () => {
    const box = document.createElement('div');
    box.innerHTML = '<button id="a">a</button><button id="b" disabled>b</button><button id="c">c</button>';
    document.body.append(box);
    expect(focusablesIn(box).map((element) => element.id)).toEqual(['a', 'c']);
    expect(nextStop(3, 2, 1)).toBe(0);
    expect(nextStop(3, 0, -1)).toBe(2);
    expect(nextStop(0, 0, 1)).toBe(-1);
    box.remove();
  });

  it('returns focus to the control that opened an overlay', () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    const back = createFocusReturn();
    back.remember();
    const other = document.createElement('button');
    document.body.append(other);
    other.focus();
    back.restore();
    expect(document.activeElement).toBe(opener);
    opener.remove();
    other.remove();
  });
});

describe('the right dock', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('shows the inspector first and keeps the chosen tab across navigation', async () => {
    const render = (station: string) => (
      <RightDock tabs={['Inspector', 'Agent']} inspector={<p data-inspector>{station} inspector</p>} agent={<p data-agent>agent</p>} />
    );
    await act(async () => root.render(render('code')));
    expect(container.querySelector('[data-right-dock]')?.getAttribute('data-right-dock')).toBe('Inspector');
    await act(async () => (container.querySelector('[data-right-dock-tab="Agent"]') as HTMLButtonElement).click());
    expect(container.querySelector('[data-agent]')).not.toBeNull();

    await act(async () => root.render(render('train')));
    expect(container.querySelector('[data-right-dock]')?.getAttribute('data-right-dock')).toBe('Agent');
    expect(container.querySelector('[data-agent]')?.textContent).toBe('agent');
  });

  it('falls back to the first tab when a preset removes the one it was on', async () => {
    await act(async () => root.render(<RightDock tabs={['Agent', 'Inspector']} inspector={<p />} agent={<p data-agent />} />));
    await act(async () => root.render(<RightDock tabs={['Inspector']} inspector={<p data-inspector />} agent={<p data-agent />} />));
    expect(container.querySelector('[data-right-dock]')?.getAttribute('data-right-dock')).toBe('Inspector');
    expect(container.querySelector('[data-inspector]')).not.toBeNull();
  });
});

describe('scroll memory', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    globalThis.localStorage.clear();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    globalThis.localStorage.clear();
  });

  it('keys an offset by project, station and panel, and clamps it to the panel', () => {
    const place = { project: 'lab', station: 'code', panel: 'files' };
    writeOffset(globalThis.localStorage, place, 640);
    expect(readOffset(globalThis.localStorage, place)).toBe(640);
    expect(readOffset(globalThis.localStorage, { ...place, station: 'project' })).toBe(0);
    expect(restoreOffset(640, 1000, 400)).toBe(600);
    expect(restoreOffset(100, 300, 400)).toBe(0);
  });

  it('puts a long list back where it was after a remount', async () => {
    const rows = Array.from({ length: 200 }, (_, index) => <p key={index}>row {index}</p>);
    const place = { project: 'lab', station: 'code', panel: 'files' };
    const measure = (element: HTMLDivElement): void => {
      Object.defineProperty(element, 'scrollHeight', { value: 4000, configurable: true });
      Object.defineProperty(element, 'clientHeight', { value: 400, configurable: true });
    };

    await act(async () => root.render(<ScrollMemory place={place}>{rows}</ScrollMemory>));
    const panel = container.querySelector('[data-scroll-memory="files"]') as HTMLDivElement;
    measure(panel);
    panel.scrollTop = 900;
    await act(async () => panel.dispatchEvent(new Event('scroll')));
    expect(readOffset(globalThis.localStorage, place)).toBe(900);

    // A station change runs the effect again with the dimensions it can measure: this is the
    // restore path, not just the write. The panel is scrolled to the top between the two, so a
    // pass here can only come from the stored offset.
    await act(async () => root.render(<ScrollMemory place={{ ...place, station: 'train' }}>{rows}</ScrollMemory>));
    const other = container.querySelector('[data-scroll-memory="files"]') as HTMLDivElement;
    measure(other);
    other.scrollTop = 0;
    await act(async () => root.render(<ScrollMemory place={place}>{rows}</ScrollMemory>));
    const reopened = container.querySelector('[data-scroll-memory="files"]') as HTMLDivElement;
    measure(reopened);
    await act(async () => root.render(<ScrollMemory place={place}>{rows}</ScrollMemory>));
    expect(reopened.scrollTop).toBe(900);
  });
});
