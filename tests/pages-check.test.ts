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
import { droppedNames, itemNames } from '../scripts/check-page-keys.mjs';

const HEADER = '| Step | What it is | Status |\n|---|---|---|\n';

describe('item names', () => {
  it('reads numbered spec items with a letter suffix and single-letter keys', () => {
    expect([...itemNames('**2.11:** a probe, 2.15 the bench, 1.18b the run sheet, R3 and D5')].sort()).toEqual(['1.18b', '2.11', '2.15', 'D5', 'R3']);
  });

  it('reads nothing from prose that names no item', () => {
    expect([...itemNames('the arm moved and nothing was measured')]).toEqual([]);
  });
});

describe('a page that dropped a name', () => {
  const older = `${HEADER}| RB | The robot interface | **2.11:** a probe. **2.15:** the bench |\n`;
  const newerWithoutProbe = `${HEADER}| RB | The robot interface | **2.15:** the bench, and the rest is open |\n`;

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

  it('watches the defects page’s headings too', () => {
    const before = '## The arm stalls when 2.11 runs\n\nBody.\n\n## Another\n';
    const after = '## The arm stalls\n\nBody.\n\n## Another\n';
    const report = droppedNames({ base: { context: '', defects: before }, branch: { context: '', defects: after } });
    expect(report).toHaveLength(1);
    expect(report[0].dropped).toEqual(['2.11']);
  });
});
