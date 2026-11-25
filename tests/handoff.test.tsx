import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  handoffMarkdown,
  intervalLine,
  intervalsOf,
  worstEpisodes,
  type HandoffInput,
} from '../src/renderer/src/stations/handoff/handoff.ts';
import { HandoffCard } from '../src/renderer/src/stations/handoff/HandoffCard.tsx';
import { DEMO_HANDOFF } from '../src/renderer/src/stations/handoff/canned.ts';
import { DEMO_AUDIT } from '../src/renderer/src/stations/audit/canned.ts';
import type { FossilEvaluation } from '../src/shared/fossil.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('the three worst episodes', () => {
  it('orders by how many checks fired and carries frame numbers rather than timestamps', () => {
    const episodes = worstEpisodes(DEMO_AUDIT, 3);
    expect(episodes).toHaveLength(3);
    // Episode 88 carries two checks: the cluster's stall and its own skew.
    expect(episodes[0]?.episode).toBe(88);
    expect(episodes[0]?.check).toBe('stall, skew');
    expect(episodes[0]?.where).toBe('episode 88 \u00b7 frame 204');
  });

  it('falls back to the episode when a flag has no frame', () => {
    const report = {
      ...DEMO_AUDIT,
      flags: [{ kind: 'resolution' as const, episode: 5, frame: null, detail: 'smaller than declared', evidence: {} }],
    };
    expect(worstEpisodes(report)[0]?.where).toBe('episode 5');
  });
});

describe('the intervals the card carries', () => {
  it('prints rate, interval, sample size and seed range together', () => {
    expect(
      intervalLine({ label: 'the first 50', rate: 74, low: 60.4, high: 84.1, n: 50, seeds: '1000-1049' }),
    ).toBe('74.0% [60.4, 84.1] n=50 seeds 1000-1049');
  });

  it('says a seed range is absent rather than leaving a gap', () => {
    expect(intervalLine({ label: 'x', rate: 65.4, low: 61.1, high: 69.4, n: 500, seeds: null })).toBe(
      '65.4% [61.1, 69.4] n=500 no seeds named',
    );
  });

  it('builds both arms from the evaluations, naming each by its size', () => {
    const whole = { rollouts: 500, rate: 65.4, seedMin: 1000, seedMax: 1499 } as FossilEvaluation;
    const slice = { rollouts: 50, rate: 74, seedMin: 1000, seedMax: 1049 } as FossilEvaluation;
    const intervals = intervalsOf(slice, whole, { candidate: 60.4, baseline: 61.1 }, { candidate: 84.1, baseline: 69.4 });
    expect(intervals.map((interval) => interval.label)).toEqual(['the first 50', 'all 500']);
    expect(intervals[1]?.seeds).toBe('1000-1499');
  });
});

describe('the Markdown that leaves the application', () => {
  it('carries the root, both intervals, the episodes and the note', () => {
    const markdown = handoffMarkdown({ ...DEMO_HANDOFF, note: 'the wrist camera stalls on the grasp' });
    expect(markdown).toContain('Reference set: `/lab/kepler-fossils/lab`');
    expect(markdown).toContain('- the first 50: 74.0% [60.4, 84.1] n=50 seeds 1000-1049');
    expect(markdown).toContain('- all 500: 65.4% [61.1, 69.4] n=500 seeds 1000-1499');
    expect(markdown).toContain('- episode 88 \u00b7 frame 204 \u00b7 stall, skew');
    expect(markdown).toContain('## Note\nthe wrist camera stalls on the grasp');
    expect(markdown).toContain('Wilson 95 percent');
  });

  it('leaves the note out entirely when nobody wrote one', () => {
    const markdown = handoffMarkdown(DEMO_HANDOFF);
    expect(markdown).not.toContain('## Note');
    expect(markdown).toContain('Worst episodes');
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
});

describe('the card on screen', () => {
  const input: HandoffInput = { ...DEMO_HANDOFF, note: '' };

  it('shows the root, both intervals and the episodes with their frames', () => {
    act(() => root.render(<HandoffCard input={input} />));
    expect(container.querySelector('.handoff-root')?.textContent).toBe('/lab/kepler-fossils/lab');
    const intervals = [...container.querySelectorAll('.handoff-interval-line')].map((row) => row.textContent);
    expect(intervals).toEqual([
      '74.0% [60.4, 84.1] n=50 seeds 1000-1049',
      '65.4% [61.1, 69.4] n=500 seeds 1000-1499',
    ]);
    const episodes = [...container.querySelectorAll('.handoff-where')].map((row) => row.textContent);
    expect(episodes[0]).toBe('episode 88 \u00b7 frame 204');
  });

  it('has exactly one free text box, and it is the only prose on the surface', () => {
    act(() => root.render(<HandoffCard input={input} />));
    const boxes = container.querySelectorAll('textarea:not(.handoff-source)');
    expect(boxes).toHaveLength(1);
    expect(container.querySelector('.handoff-prose')).not.toBeNull();
  });

  it('copies the same bytes it renders, and says so', async () => {
    const copied: string[] = [];
    act(() => root.render(<HandoffCard input={input} onCopy={(text) => copied.push(text)} />));
    const button = container.querySelector<HTMLButtonElement>('.handoff-copy');
    await act(async () => {
      button?.click();
      await Promise.resolve();
    });
    expect(copied).toHaveLength(1);
    expect(copied[0]).toContain('Reference set: `/lab/kepler-fossils/lab`');
    expect(button?.textContent).toBe('copied as Markdown');
  });
});
