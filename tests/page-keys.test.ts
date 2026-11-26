// @vitest-environment node
/**
 * The two union-merged pages hold one key per item.
 *
 * `.gitattributes` sets `merge=union` on `KEPLER_CONTEXT.md` and `KNOWN-DEFECTS.md`, which keeps
 * both sides of an append collision instead of raising a conflict. That is right for two lanes
 * editing their own rows and it is silent about the same row written twice — KEPL-81 brought `main`
 * in and ended up with two `RB` rows side by side, and nobody was asked.
 *
 * This test runs the same check the gate runs, against the pages as they are on disk, so a
 * duplicated row is a red suite rather than something the next reader has to notice.
 */
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { CONTEXT_PAGE, DEFECTS_PAGE, duplicateKeys } from '../scripts/check-page-keys.mjs';

describe('the pages merge=union resolves silently', () => {
  it('carries every row and heading once', async () => {
    const context = await readFile(CONTEXT_PAGE, 'utf8');
    const defects = await readFile(DEFECTS_PAGE, 'utf8');
    expect(duplicateKeys({ context, defects })).toEqual([]);
  });

  it('catches two rows keyed RB, which is what a union collision left in flight', () => {
    const context = ['| Key | What |', '|---|---|', '| RB | a row |', '| RB | the same row again |'].join('\n');
    expect(duplicateKeys({ context, defects: '' })).toEqual([
      { page: CONTEXT_PAGE, key: 'RB', lines: [3, 4] },
    ]);
  });

  it('catches a heading written twice in the defects page', () => {
    const defects = ['## A defect', '', 'text', '', '## A defect', '', 'more text'].join('\n');
    expect(duplicateKeys({ context: '', defects })).toEqual([
      { page: DEFECTS_PAGE, key: 'A defect', lines: [1, 5] },
    ]);
  });

  it('does not count a table header, which every table repeats', () => {
    const context = ['| Step | What |', '|---|---|', '| 1 | one |', '', '| Step | What |', '|---|---|', '| 2 | two |'].join('\n');
    expect(duplicateKeys({ context, defects: '' })).toEqual([]);
  });
});
