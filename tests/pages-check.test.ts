// @vitest-environment node
/**
 * The check for a page that lies by subtraction.
 *
 * `KEPLER_CONTEXT.md` and `KNOWN-DEFECTS.md` carry `merge=union`, so two copies of a row are kept
 * rather than conflicted — and the two copies are not identical: the older is a strict subset of the
 * newer. Deleting "the stale copy" by a marker it lacks therefore deletes whatever only that copy
 * said. On 26 November KEPL-81 lost `2.11` from the `RB` row exactly that way and `main` claimed the
 * bench while omitting the probe.
 *
 * The first test below is that incident, written out: it is the bug the check exists to catch, and a
 * gate is only proved by the bug it would have caught.
 */
import { describe, expect, it } from 'vitest';
// @ts-expect-error - the gate is a plain .mjs script with no types of its own.
import { droppedNames, hasMarkers, itemNames } from '../scripts/check-page-keys.mjs';

const HEADER = '| Step | What it is | Status |\n|---|---|---|\n';

describe('item names', () => {
  it('reads the bolded markers a row asserts, and not the names in its title', () => {
    const row = '| RB | The robot interface (2.1, 2.2, 2.11, 2.15, 3.9) | **2.11:** a probe. **2.15:** the bench. **3.9:** equivalence |';
    expect([...itemNames(row)].sort()).toEqual(['2.11', '2.15', '3.9']);
  });

  it('falls back to plain names in prose that carries no markers', () => {
    expect([...itemNames('the same arm model has produced 98 percent on one unit and 18 percent on another; 1.18b and R3')].sort()).toEqual(['1.18b', 'R3']);
  });

  it('reads nothing from prose that names no item', () => {
    expect([...itemNames('the arm moved and nothing was measured')]).toEqual([]);
  });
});

describe('a page that dropped a name', () => {
  // The row's title names every item and survives any sentence being deleted, so the reproduction
  // keeps it: this is the shape that defeated a check counting plain names.
  const TITLE = '| RB | The robot interface (2.1, 2.2, 2.11, 2.15, 3.9) |';
  const older = `${HEADER}${TITLE} **2.11:** a probe. **2.15:** the bench |\n`;
  const newerWithoutProbe = `${HEADER}${TITLE} **2.15:** the bench, and the rest is open |\n`;

  it('fails on the name the surviving row lost, and names both lines', () => {
    const report = droppedNames({ base: { context: older, defects: '' }, branch: { context: newerWithoutProbe, defects: '' } });
    expect(report).toHaveLength(1);
    expect(report[0].dropped).toEqual(['2.11']);
    expect(report[0].reason).toBe('the name is gone from the row');
    expect(report[0].wasAt).toBe(3);
    expect(report[0].line).toBe(3);
  });

  it('passes when the surviving row still names everything', () => {
    const report = droppedNames({ base: { context: older, defects: '' }, branch: { context: older, defects: '' } });
    expect(report).toEqual([]);
  });

  it('fails a row that is gone entirely rather than treating it as an absence', () => {
    const report = droppedNames({ base: { context: older, defects: '' }, branch: { context: `${HEADER}| W1 | something else | 1.14 |\n`, defects: '' } });
    expect(report).toHaveLength(1);
    expect(report[0].reason).toBe('the row is gone');
  });

  it('fails a row it cannot parse the same way it fails a missing name', () => {
    const unreadable = `${HEADER}| RB | The robot interface | nothing to read here |\n`;
    const report = droppedNames({ base: { context: older, defects: '' }, branch: { context: unreadable, defects: '' } });
    expect(report).toHaveLength(1);
    expect(report[0].reason).toBe('the row carries no names this check can read');
  });

  it('lets a declared removal through, and only that name', () => {
    const allowed = droppedNames({
      base: { context: older, defects: '' },
      branch: { context: newerWithoutProbe, defects: '' },
      allowed: new Set(['2.11']),
    });
    expect(allowed).toEqual([]);
    const stillCaught = droppedNames({
      base: { context: older, defects: '' },
      branch: { context: `${HEADER}| RB | The robot interface | nothing |\n`, defects: '' },
      allowed: new Set(['2.11']),
    });
    expect(stillCaught[0]?.reason).toBe('the row carries no names this check can read');
  });

  // KEPL-75's case, which failed this gate on #144 for a change that removed nothing: the row had no
  // bolded marker, the branch bolded a clause that happens to name one item, and reading each row on
  // its own terms flipped the head into marker mode — so `1.21` and `1.27` read as dropped.
  it('passes a row that gains a bolded claim without losing a name', () => {
    const before = `${HEADER}| EQ | The way in (1.21–1.23, 1.27) | the sampler is declared, not measured |\n`;
    const after = `${HEADER}| EQ | The way in (1.21–1.23, 1.27) | the sampler is declared and **1.23 is a record rather than a preview** |\n`;
    expect(hasMarkers(before)).toBe(false);
    expect(hasMarkers(after)).toBe(true);
    expect(droppedNames({ base: { context: before, defects: '' }, branch: { context: after, defects: '' } })).toEqual([]);
  });

  it('still catches a plain row that loses a plain name', () => {
    const before = `${HEADER}| RB | 1.21–1.23, 1.27 | the sampler is declared |\n`;
    const after = `${HEADER}| RB | 1.21–1.23 | the sampler is declared |\n`;
    const report = droppedNames({ base: { context: before, defects: '' }, branch: { context: after, defects: '' } });
    expect(report).toHaveLength(1);
    expect(report[0].dropped).toEqual(['1.27']);
  });

  it('watches the defects page’s headings too', () => {
    const before = '## The arm stalls when 2.11 runs\n\nBody.\n\n## Another\n';
    const after = '## The arm stalls\n\nBody.\n\n## Another\n';
    const report = droppedNames({ base: { context: '', defects: before }, branch: { context: '', defects: after } });
    expect(report).toHaveLength(1);
    expect(report[0].dropped).toEqual(['2.11']);
  });
});
