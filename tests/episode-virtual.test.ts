import { describe, expect, it } from 'vitest';
import {
  clampScrollTop,
  maxScrollTop,
  scrollExtent,
  scrollTopFor,
  stepped,
  visibleRange,
} from '../src/renderer/src/stations/episode/virtual.ts';

const viewport = { height: 400, rowHeight: 24 };
const COUNT = 1693;

describe('the rendered window', () => {
  it('renders the top of the list, plus overscan, at scroll zero', () => {
    expect(visibleRange(0, viewport, COUNT, 6)).toEqual({ start: 0, end: 24 });
  });

  it('moves one row per row height and never more than the window plus both overscans', () => {
    for (const scrollTop of [0, 23, 24, 480, 9600, 40632 - 400]) {
      const range = visibleRange(scrollTop, viewport, COUNT, 6);
      const rows = range.end - range.start;
      expect(rows).toBeLessThanOrEqual(Math.ceil(400 / 24) + 1 + 12);
      expect(range.start).toBeGreaterThanOrEqual(0);
      expect(range.end).toBeLessThanOrEqual(COUNT);
    }
  });

  it('stops at the last row instead of scrolling past it', () => {
    const range = visibleRange(maxScrollTop(COUNT, viewport), viewport, COUNT, 6);
    expect(range.end).toBe(COUNT);
    expect(range.start).toBeLessThan(COUNT);
  });

  it('renders nothing for an empty list, a zero height or a bad row height', () => {
    expect(visibleRange(0, viewport, 0)).toEqual({ start: 0, end: 0 });
    expect(visibleRange(0, { height: 0, rowHeight: 24 }, COUNT)).toEqual({ start: 0, end: 0 });
    expect(visibleRange(0, { height: 400, rowHeight: 0 }, COUNT)).toEqual({ start: 0, end: 0 });
  });

  it('treats a negative scroll as the top of the list', () => {
    expect(visibleRange(-500, viewport, COUNT, 0)).toEqual({ start: 0, end: 18 });
  });
});

describe('the scroll extent', () => {
  it('is exactly one row height per episode, which is what makes the last row reachable', () => {
    expect(scrollExtent(COUNT, viewport)).toBe(1693 * 24);
    expect(maxScrollTop(COUNT, viewport)).toBe(1693 * 24 - 400);
  });

  it('clamps a scroll position that the browser could not produce', () => {
    expect(clampScrollTop(-10, COUNT, viewport)).toBe(0);
    expect(clampScrollTop(999999, COUNT, viewport)).toBe(maxScrollTop(COUNT, viewport));
  });

  it('never asks for a negative extent when there is nothing to show', () => {
    expect(scrollExtent(0, viewport)).toBe(0);
    expect(maxScrollTop(0, viewport)).toBe(0);
  });
});

describe('keeping the selection in view', () => {
  it('does not move the list when the row is already visible', () => {
    expect(scrollTopFor(5, 0, viewport, COUNT)).toBe(0);
    expect(scrollTopFor(10, 120, viewport, COUNT)).toBe(120);
  });

  it('scrolls up just far enough to reveal a row above the window', () => {
    expect(scrollTopFor(4, 240, viewport, COUNT)).toBe(96);
  });

  it('scrolls down just far enough to reveal a row below the window', () => {
    // Row 20 ends at 504, which is 104 past the bottom of a 400px window at 0.
    expect(scrollTopFor(20, 0, viewport, COUNT)).toBe(504 - 400);
  });

  it('cannot scroll past either end', () => {
    expect(scrollTopFor(0, 5000, viewport, COUNT)).toBe(0);
    expect(scrollTopFor(1692, 0, viewport, COUNT)).toBe(maxScrollTop(COUNT, viewport));
  });
});

describe('stepping the selection', () => {
  it('moves one position and stops at either end', () => {
    expect(stepped(0, 1, COUNT)).toBe(1);
    expect(stepped(10, -1, COUNT)).toBe(9);
    expect(stepped(0, -1, COUNT)).toBe(0);
    expect(stepped(COUNT - 1, 1, COUNT)).toBe(COUNT - 1);
  });

  it('selects the first position when nothing is selected, whichever way the first key points', () => {
    expect(stepped(null, 1, COUNT)).toBe(0);
    expect(stepped(null, -1, COUNT)).toBe(0);
  });

  it('selects nothing when there is nothing to select', () => {
    expect(stepped(null, 1, 0)).toBeNull();
    expect(stepped(4, 1, 0)).toBeNull();
  });

  it('walks every one of the 1,693 rows and no row twice', () => {
    const seen: number[] = [];
    let position = stepped(null, 1, COUNT);
    while (position !== null && seen.length <= COUNT) {
      seen.push(position);
      const next = stepped(position, 1, COUNT);
      if (next === position) {
        break;
      }
      position = next;
    }
    expect(seen).toHaveLength(COUNT);
    expect(new Set(seen).size).toBe(COUNT);
  });
});
