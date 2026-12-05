/**
 * K31: an Inspect Robots log (schema v3), scored with Kepler's statistics: every trial a row, each
 * scene a cluster, an errored trial left out rather than failed, and two logs of the same task
 * compared trial by trial.
 */
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AttemptBook } from '../src/main/attempts/index.ts';
import { readInspectLog } from '../src/main/import/inspect-robots.ts';
import { KaggleModelTests } from '../src/main/model-test/kaggle-eval.ts';
import { readKernelSources } from '../src/main/model-test/kernel.ts';
import { compareModelTests, scoreRun } from '../src/main/model-test/score.ts';

const ROOT = path.join(__dirname, '..');
const LOGS = path.join(ROOT, 'fixtures', 'inspect-robots');
const strong = path.join(LOGS, 'cubepick-reach_molmoact2.json');
const weak = path.join(LOGS, 'cubepick-reach_openvla.json');

function store() {
  const folder = mkdtempSync(path.join(tmpdir(), 'kepler-inspect-'));
  return new KaggleModelTests({
    storeFile: path.join(folder, 'model-tests.json'),
    book: new AttemptBook({ file: path.join(folder, 'attempts.db') }),
    username: async () => 'nobody',
    driverFor: () => {
      throw new Error('no Kaggle here');
    },
    inspect: () => {
      throw new Error('no Hub here');
    },
    sources: () => readKernelSources(path.join(ROOT, 'sim')),
    outputRoot: () => path.join(folder, 'out'),
  });
}

describe('Inspect Robots logs', () => {
  it('reads every scored trial and leaves an errored one out', () => {
    const reading = readInspectLog(readFileSync(strong, 'utf8'));
    expect(reading.task).toBe('cubepick-reach');
    expect(reading.policy).toBe('molmoact2');
    expect(reading.scoreKey).toBe('success');
    expect(reading.rows).toHaveLength(39);
    expect(reading.errored).toBe(1);
    expect(new Set(reading.rows.map((row) => row.task_group)).size).toBe(8);
  });

  it('refuses a version it does not know and a run that did not finish', () => {
    const log = JSON.parse(readFileSync(strong, 'utf8')) as Record<string, unknown>;
    expect(() => readInspectLog(JSON.stringify({ ...log, version: 9 }))).toThrow(/versions 1 to 3/);
    expect(() => readInspectLog(JSON.stringify({ ...log, status: 'error' }))).toThrow(/partial run is never scored/);
    expect(() => readInspectLog('not json')).toThrow(/not JSON/);
  });

  it('scores an imported log with a clustered interval and compares two logs trial by trial', async () => {
    const tests = store();
    const a = await tests.importInspect(strong);
    const b = await tests.importInspect(weak);
    expect(a.state).toBe('done');
    expect(a.line).toBe('Imported from Inspect Robots');
    expect(a.sentence).toMatch(/1 trial errored or abstained and are left out, not counted as failures/);
    const score = await scoreRun(a.folder!);
    expect(score.episodes).toBe(39);
    expect(score.method).toBe('cluster-robust-wilson');
    expect(score.low).toBeLessThan(score.rate);
    const compared = await compareModelTests({ folder: a.folder! }, { folder: b.folder! });
    expect(compared.ok).toBe(true);
    if (!compared.ok) return;
    /** Only the 39 trials both logs scored are paired; the weaker model is clearly worse. */
    expect(compared.pairs).toBe(39);
    expect(compared.highPoints).toBeLessThan(0);
    expect(compared.line).toMatch(/^molmoact2 is better by \d+ points$/);
  });
});
