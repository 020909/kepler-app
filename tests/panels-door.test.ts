// @vitest-environment node
/**
 * The three doors, driven through the channels they open.
 *
 * These three panels each had content in the main process and no way for a window to ask for it,
 * which is the difference this file exists to close: it calls the handlers' own functions with the
 * files the capture photographs, and reads back what a person would see. The numbers come from
 * `attributionPanel`, `physicalDiff` and `compareSolvers` — the assertions here check that the
 * channels carry those modules' answers rather than agreeing with numbers retyped beside them.
 *
 * The attribution pair is the recorded fixture `scripts/attribution-fixture.mjs` writes, and the
 * physical pair is two models the repository already commits, so nothing here depends on a physics
 * run or on a machine having MuJoCo.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { readAttribution, readCrossSim, readPhysicalDiff } from '../src/main/ipc/panels.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const FIXTURE = path.join(ROOT, 'fixtures', 'attribution');
const before = path.join(ROOT, 'fixtures', 'lies', 'self-collision-zero', 'robot.xml');
const after = path.join(ROOT, 'fixtures', 'lies', 'self-collision-clear', 'robot.xml');

const temporary: string[] = [];
function scratch(): string {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'kepler-panels-'));
  temporary.push(folder);
  return folder;
}

afterAll(() => {
  for (const folder of temporary) rmSync(folder, { recursive: true, force: true });
});

describe('the attribution door', () => {
  it('ranks the fixture pair and names the divergence the bench records', async () => {
    expect(existsSync(path.join(FIXTURE, 'failed.jsonl')), 'run scripts/attribution-fixture.mjs').toBe(true);
    const answer = await readAttribution({
      failed: path.join(FIXTURE, 'failed.jsonl'),
      baseline: path.join(FIXTURE, 'baseline.jsonl'),
      ablations: path.join(FIXTURE, 'ablations.json'),
    });
    expect(answer.ok).toBe(true);
    if (!answer.ok) return;
    const { panel } = answer;
    expect(panel.error).toBeNull();
    expect(panel.empty).toBeNull();
    expect(panel.verdict).toBe('cause');
    expect(panel.marker?.t).toBeCloseTo(1.2, 6);
    expect(panel.marker?.joint).toBe(0);
    // Two of the three ablations flip at least once; the one that never does is not ranked.
    expect(panel.causes.map((cause) => cause.factor)).toEqual(['observation latency', 'friction']);
    expect(panel.causes[0]?.factor).toBe('observation latency');
    // The evidence a row opens is the frame and the joint, and every cause carries it.
    expect(panel.causes[0]?.evidence.map((link) => link.kind)).toEqual(['frame', 'joint']);
    /**
     * The same divergence `docs/attribution.json` records for the planted case, so a fixture that
     * drifts from the bench fails here rather than in a picture nobody compares against a number.
     */
    const record = JSON.parse(readFileSync(path.join(ROOT, 'docs', 'attribution.json'), 'utf8')) as {
      divergence: { t: number };
      caused: { lead: string };
    };
    expect(panel.marker?.t).toBeCloseTo(record.divergence.t, 6);
    expect(panel.causes[0]?.factor).toBe(record.caused.lead);
  });

  it('names the log that is missing rather than ranking what is left', async () => {
    const absent = path.join(scratch(), 'never-written.jsonl');
    const answer = await readAttribution({ failed: path.join(FIXTURE, 'failed.jsonl'), baseline: absent });
    expect(answer.ok).toBe(true);
    if (!answer.ok) return;
    expect(answer.panel.error).toContain('never-written.jsonl');
    expect(answer.panel.causes).toHaveLength(0);
  });

  it('says what to name when no run is named at all', async () => {
    const answer = await readAttribution({});
    expect(answer.ok).toBe(true);
    if (!answer.ok) return;
    expect(answer.panel.empty).toContain('No passing baseline');
    expect(answer.panel.error).toBeNull();
  });

  it('refuses in the reader’s words when a log is there and is not a step log', async () => {
    const folder = scratch();
    const broken = path.join(folder, 'broken.jsonl');
    const { writeFileSync } = await import('node:fs');
    writeFileSync(broken, 'this is not a frame\n', 'utf8');
    const answer = await readAttribution({ failed: broken, baseline: path.join(FIXTURE, 'baseline.jsonl') });
    expect(answer.ok).toBe(false);
    if (answer.ok) return;
    expect(answer.sentence).toContain('broken.jsonl');
  });
});

describe('the physical diff door', () => {
  it('shows the two frames the changed model moves, beside the source lines', async () => {
    const result = await readPhysicalDiff({ file: 'models/gripper.xml', before, after });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { diff } = result;
    expect(diff.changes).toHaveLength(2);
    expect(diff.changes.every((change) => change.subject === 'frame')).toBe(true);
    expect(diff.changes.map((change) => change.name).sort()).toEqual(['left_joint', 'right_joint']);
    // The line numbers are read out of the after-text, which is what makes a row checkable.
    expect(diff.changes.every((change) => change.line > 0)).toBe(true);
    expect(diff.source.additions).toBeGreaterThan(0);
    expect(diff.source.deletions).toBeGreaterThan(0);
    expect(diff.assumptions.length).toBeGreaterThan(0);
    expect(diff.sentence).toContain('2 physical change(s)');
  });

  it('names the side that would not read instead of drawing half a diff', async () => {
    const result = await readPhysicalDiff({ file: 'models/gripper.xml', before: path.join(scratch(), 'gone.xml'), after });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.sentence).toContain('gone.xml');
  });
});

describe('the cross-sim door', () => {
  it('refuses with the artifact that is missing rather than reporting a comparison', async () => {
    const configured = process.env['KEPLER_PYTHON'];
    delete process.env['KEPLER_PYTHON'];
    try {
      const answer = await readCrossSim({ simRoot: scratch(), userData: scratch() });
      expect(answer.ok).toBe(false);
      if (answer.ok) return;
      expect(answer.sentence).toMatch(/interpreter with MuJoCo|is not on this machine/);
    } finally {
      if (configured !== undefined) process.env['KEPLER_PYTHON'] = configured;
    }
  });
});
