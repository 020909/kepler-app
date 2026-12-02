// @vitest-environment node
/**
 * What the attribution panel is given to draw: the marker, the ranked causes with their evidence
 * links, the A/B result, and the two sentences for the cases where there is nothing to draw.
 *
 * The words matter as much as the numbers here. "No passing baseline to compare" and "the step log
 * is not there" are different states, and a panel that printed the same empty box for both would teach
 * a person that a missing artifact and a healthy run look alike.
 */
import { describe, expect, it } from 'vitest';
import { firstDivergence } from '../src/main/attribution/align.ts';
import { attributionReport } from '../src/main/attribution/counterfactual.ts';
import { attributionPanel, evidenceLinks } from '../src/main/attribution/panel.ts';
import type { RuntimeFrame } from '../src/shared/invariants/runtime.ts';

function trace(jumpAt: number | null): RuntimeFrame[] {
  return Array.from({ length: 600 }, (_, index) => {
    const t = index / 100;
    return { t, qpos: [0.1 * Math.sin(t) + (jumpAt !== null && t >= jumpAt ? 0.4 : 0)], qvel: [0], ctrl: [0], contactDepth: 0, contactCount: 0 };
  });
}

const divergence = firstDivergence({ failed: trace(4.12), baseline: trace(null) });
const report = attributionReport(divergence, [
  { factor: 'observation latency', trials: 6, flips: 6 },
  { factor: 'friction ×2', trials: 6, flips: 1 },
]);

describe('the attribution panel', () => {
  it('places a marker that names the joint, the frame and the threshold that decided it', () => {
    const panel = attributionPanel({ report });
    expect(panel.marker?.joint).toBe(0);
    expect(panel.marker?.frame).toBe(412);
    expect(panel.marker?.t).toBeCloseTo(4.12, 6);
    expect(panel.marker?.sentence).toContain('joint 0');
    expect(panel.marker?.sentence).toContain('0.05');
    expect(panel.empty).toBeNull();
    expect(panel.error).toBeNull();
  });

  it('gives every cause the three kinds of evidence link', () => {
    const panel = attributionPanel({ report, source: { file: 'models/panda.xml', line: 88 } });
    expect(panel.causes.map((cause) => cause.factor)).toEqual(['observation latency', 'friction ×2']);
    expect(panel.causes[0]?.sentence).toContain('6 of 6');
    expect(panel.causes[0]?.evidence.map((link) => link.kind)).toEqual(['frame', 'joint', 'source']);
    const source = panel.causes[0]?.evidence.find((link) => link.kind === 'source');
    expect(source?.label).toBe('models/panda.xml:88');
  });

  it('drops the source link rather than inventing one when there is no provenance', () => {
    const links = evidenceLinks(divergence, null);
    expect(links.map((link) => link.kind)).toEqual(['frame', 'joint']);
  });

  it('reads "No passing baseline to compare" with the reason when there is no baseline', () => {
    const panel = attributionPanel({ report: null, baselineAbsence: 'the folder holds one run, which failed' });
    expect(panel.headline).toBe('No passing baseline to compare');
    expect(panel.empty).toContain('A passing baseline is what a divergence is measured from');
    expect(panel.empty).toContain('the folder holds one run, which failed');
    expect(panel.marker).toBeNull();
  });

  it('names the missing artifact instead of showing an empty panel', () => {
    const panel = attributionPanel({ report: null, missing: ['physics/press-0007.jsonl'] });
    expect(panel.error).toContain('physics/press-0007.jsonl');
    expect(panel.headline).not.toBe('No passing baseline to compare');
    expect(panel.empty).toBeNull();
  });

  it('carries the sealed comparison beside the causes', () => {
    const panel = attributionPanel({ report, comparison: { eligible: true, difference: 0.25, low: 0.11, high: 0.38, p: 0.004, sentence: 'claim-eligible · 30 paired scenes' } });
    expect(panel.comparison?.difference).toBe(0.25);
    expect(panel.comparison?.eligible).toBe(true);
  });
});
