// @vitest-environment node
/**
 * The diff between two attempts, held against absence as hard as against change.
 *
 * The failure this guards is a diff drawn across a field one side cannot answer: a null rendered
 * as "changed from (nothing)" reads as a fact about the run when it is a fact about the record.
 */
import { describe, expect, it } from 'vitest';
import { diffComposed, differenceLine, fieldAbsence, sectionLine } from '../src/shared/config-diff.ts';
import type { ComposedConfig } from '../src/shared/config.ts';

function composed(entries: Array<[string, string, string?]>): ComposedConfig {
  return {
    file: '/lab/config.yaml',
    entries: entries.map(([path, resolved, source]) => ({
      path,
      fileValue: resolved,
      resolvedValue: resolved,
      source: (source ?? 'file') as 'file',
      origin: null,
    })),
    targets: [],
    unresolved: [],
  };
}

describe('two composed configs', () => {
  it('reports the keys that moved, added and removed, and counts the ones that did not', () => {
    const left = composed([
      ['training.device', 'cpu'],
      ['policy.lr', '0.0001'],
      ['policy.dropout', '0.1'],
    ]);
    const right = composed([
      ['training.device', 'cuda', 'cli'],
      ['policy.lr', '0.0001'],
      ['policy.batch', '64'],
    ]);
    const comparison = diffComposed(left, right);
    expect(comparison.differences.map((difference) => [difference.key, difference.kind])).toEqual([
      ['training.device', 'changed'],
      ['policy.batch', 'only-right'],
      ['policy.dropout', 'only-left'],
    ]);
    expect(comparison.sameCount).toBe(1);
    expect(comparison.sentence).toBe('3 keys differ of 4 · 1 identical');
    // The band a value came from is part of the difference: a cli override is not a file edit.
    expect(comparison.differences[0]!.rightFrom).toBe('cli');
  });

  it('counts what moved by section, because 131 lines is not a diff a person reads', () => {
    const left = composed([
      ['policy._target_', 'a'],
      ['policy.lr', '0.0001'],
      ['training.device', 'cpu'],
    ]);
    const right = composed([
      ['policy.lr', '0.0002'],
      ['policy.dropout', '0.1'],
      ['dataset.repo', 'me/pusht'],
    ]);
    const comparison = diffComposed(left, right);
    const bySection = Object.fromEntries(comparison.sections.map((section) => [section.section, section]));
    expect(bySection['policy']).toEqual({ section: 'policy', changed: 1, added: 1, removed: 1 });
    expect(bySection['training']).toEqual({ section: 'training', changed: 0, added: 0, removed: 1 });
    expect(bySection['dataset']).toEqual({ section: 'dataset', changed: 0, added: 1, removed: 0 });
    expect(sectionLine(bySection['policy']!)).toBe('policy \u00b7 1 changed, 1 added, 1 removed');
  });

  it('says no key differs rather than printing an empty diff', () => {
    const one = composed([['training.device', 'cpu']]);
    const comparison = diffComposed(one, composed([['training.device', 'cpu']]));
    expect(comparison.differences).toEqual([]);
    expect(comparison.sentence).toBe('no key differs between these two attempts');
  });

  it('refuses the comparison when one side cannot be composed, and names the side', () => {
    const comparison = diffComposed(null, composed([['training.device', 'cpu']]), {
      left: '413',
      right: '#412',
    });
    expect(comparison.absences).toEqual([
      '413 names no config this build can compose, so nothing on that side can be compared',
    ]);
    // The differences are still counted from the side that exists, which is a fact worth having.
    expect(comparison.differences.map((difference) => difference.kind)).toEqual(['only-right']);
  });

  it('reads a line the way a person scans it', () => {
    const comparison = diffComposed(
      composed([['training.device', 'cpu'], ['policy.dropout', '0.1']]),
      composed([['training.device', 'cuda', 'cli'], ['policy.batch', '64']]),
    );
    const lines = comparison.differences.map(differenceLine);
    expect(lines).toContain('training.device  cpu → cuda  (from cli)');
    expect(lines).toContain('policy.batch  added → 64  (from file)');
    expect(lines).toContain('policy.dropout  0.1 → removed  (from file)');
  });

  it('names which side cannot answer a field, rather than diffing over absence', () => {
    expect(fieldAbsence('checkpoint', null, null)).toBe(
      'checkpoint: neither attempt names one, so there is nothing to compare',
    );
    expect(fieldAbsence('checkpoint', 'a11f3c9', null)).toBe(
      'checkpoint: only one of the two attempts names one, so the difference is an absence rather than a change',
    );
    expect(fieldAbsence('checkpoint', 'a11f3c9', 'b71c2ee')).toBeNull();
  });
});
