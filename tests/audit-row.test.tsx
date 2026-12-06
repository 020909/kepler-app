import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  auditLine,
  arrivalOf,
  checkName,
  flaggedEpisodes,
  largestCluster,
  pairFlags,
} from '../src/renderer/src/stations/audit/audit.ts';
import { AuditStrip } from '../src/renderer/src/stations/audit/AuditStrip.tsx';
import { DEMO_AUDIT } from '../src/renderer/src/stations/audit/canned.ts';
import type { AuditReport } from '../src/shared/audit.ts';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('the check a flag names', () => {
  it('names the rule that fired rather than a score', () => {
    expect(checkName('stall')).toBe('a camera stalls');
    expect(checkName('duplicate-initial-state')).toBe('the same initial state twice');
  });

  it('carries the episode and the exact frame, not just the episode', () => {
    const rows = flaggedEpisodes(DEMO_AUDIT);
    expect(rows[0]?.where).toBe('episode 62 \u00b7 frame 0');
    expect(rows[0]?.check).toBe('the same initial state twice');
    expect(rows.every((row) => row.kind !== undefined)).toBe(true);
  });

  it('folds several flags on one episode into one row that counts them', () => {
    const twice: AuditReport = {
      ...DEMO_AUDIT,
      flags: [
        { kind: 'stall', episode: 74, frame: 312, detail: 'a camera stalls', evidence: {} },
        { kind: 'skew', episode: 74, frame: 300, detail: 'cameras disagree', evidence: {} },
      ],
    };
    const rows = flaggedEpisodes(twice);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.flags).toBe(2);
    expect(rows[0]?.check).toBe('a camera stalls');
  });
});

describe('the cluster line', () => {
  it('counts the episodes a person can arrive at, and names the check and the span', () => {
    const cluster = largestCluster(DEMO_AUDIT);
    expect(cluster?.kind).toBe('stall');
    expect(cluster?.episodes).toHaveLength(21);
    expect(cluster?.from).toBe(74);
    expect(cluster?.to).toBe(94);
    expect(cluster?.sentence).toBe('21 of 22 are one cluster: a camera stalls, episodes 74 to 94');
  });

  it('says one episode rather than pretending a group', () => {
    const single: AuditReport = {
      ...DEMO_AUDIT,
      flags: [{ kind: 'skew', episode: 88, frame: 204, detail: 'two cameras disagree', evidence: {} }],
    };
    expect(largestCluster(single)?.sentence).toBe('1 of 1 are one cluster: cameras out of step, episode 88');
  });

  it('has nothing to say about a clean dataset', () => {
    expect(largestCluster({ ...DEMO_AUDIT, flags: [] })).toBeNull();
    expect(flaggedEpisodes({ ...DEMO_AUDIT, flags: [] })).toEqual([]);
  });

  it('keeps the flags about a pair of episodes rather than dropping them', () => {
    const pair: AuditReport = {
      ...DEMO_AUDIT,
      flags: [
        { kind: 'duplicate-initial-state', episode: null, frame: null, detail: 'episodes 41 and 62 begin alike', evidence: {} },
      ],
    };
    expect(pairFlags(pair)).toHaveLength(1);
    expect(flaggedEpisodes(pair)).toEqual([]);
  });
});

describe('the arrival', () => {
  it('is the frame the check can see, and the episode when there is none', () => {
    expect(arrivalOf({ frame: 312 })).toBe(312);
    expect(arrivalOf({ frame: null })).toBeNull();
  });

  it('counts flagged episodes and states what was scanned', () => {
    expect(auditLine(DEMO_AUDIT)).toBe('22 flagged of 1,693 episodes \u00b7 scanned in 8.4 s');
  });
});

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
  useKeplerStore.setState({ verdicts: [] });
});

describe('the audit strip on screen', () => {
  it('shows the cluster and rows that name their check', () => {
    act(() => root.render(<AuditStrip report={DEMO_AUDIT} />));
    expect(container.querySelector('[data-cluster="stall"]')?.textContent).toBe(
      '21 of 22 are one cluster: a camera stalls, episodes 74 to 94',
    );
    const rows = [...container.querySelectorAll('[data-check]')];
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0]?.getAttribute('data-check')).toBe('duplicate-initial-state');
    expect(rows[0]?.textContent).toContain('episode 62 \u00b7 frame 0');
  });

  it('arrives at the episode and the frame in one keystroke', () => {
    const arrived: { episode: number; frame: number | null }[] = [];
    act(() =>
      root.render(
        <AuditStrip
          report={DEMO_AUDIT}
          onArrive={(episode, frame) => arrived.push({ episode, frame })}
        />,
      ),
    );
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    });
    expect(arrived).toEqual([{ episode: 62, frame: 0 }]);
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'j' }));
    });
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    });
    expect(arrived[1]).toEqual({ episode: 74, frame: 312 });
  });

  it('labels a recorded scan rather than passing it off as this folder', () => {
    act(() => root.render(<AuditStrip report={DEMO_AUDIT} source="recorded" />));
    const label = container.querySelector('[data-audit-source="recorded"]');
    expect(label?.textContent).toBe('a recorded scan, kept for the demo: this folder has not been scanned');

    act(() => root.render(<AuditStrip report={DEMO_AUDIT} source="live" />));
    expect(container.querySelector('[data-audit-source="recorded"]')).toBeNull();
  });

  it('classifies a failed episode and opens the frame its stall names', () => {
    useKeplerStore.setState({
      verdicts: [
        {
          id: 'v1',
          target: { kind: 'episode', id: 74 },
          value: 'fail',
          reason: 'camera-stall',
          actor: 'test',
          at: '2026-01-01T00:00:00.000Z',
          supersedes: null,
        },
      ],
    });
    const arrived: { episode: number; frame: number | null }[] = [];
    act(() =>
      root.render(
        <AuditStrip
          report={{
            ...DEMO_AUDIT,
            flags: [{ kind: 'stall', episode: 74, frame: 5, detail: 'the arm froze before the grasp', evidence: {} }],
          }}
          onArrive={(episode, frame) => arrived.push({ episode, frame })}
        />,
      ),
    );
    const archetype = container.querySelector('[data-archetype="pre-grasp-stall"]');
    expect(archetype?.textContent).toContain('Pre-grasp stall');
    const open = archetype?.querySelector('button');
    expect(open).not.toBeNull();
    act(() => open?.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(arrived).toEqual([{ episode: 74, frame: 5 }]);
  });

  it('is absent rather than empty when nothing is flagged', () => {
    act(() => root.render(<AuditStrip report={{ ...DEMO_AUDIT, flags: [] }} />));
    expect(container.querySelector('.audit')).toBeNull();
  });
});
