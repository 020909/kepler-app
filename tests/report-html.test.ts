// @vitest-environment node
/**
 * The standalone report: one document, no network, and every value escaped.
 *
 * A report is copied out of the application and opened somewhere Kepler cannot see. So the test is
 * about what the file itself guarantees: no script, no external URL, exact pins and hashes, the
 * numbers the caller supplied, and an injection in a model id or failure label rendered as text.
 */
import { describe, expect, it } from 'vitest';
import { escapeHtml, reportHtml, type ReportHtmlInput } from '../src/main/report/html.ts';

const BASE: ReportHtmlInput = {
  modelId: 'lerobot/diffusion_pusht',
  testId: 'mt-2026-12-06',
  benchmark: 'PushT',
  state: 'done',
  verified: true,
  folder: '/Users/lab/results/mt-2026-12-06',
  finishedAt: '2026-12-06T12:00:00.000Z',
  revisions: ['046fc281b07dcb97b191aaf3d48b457347f3dabe'],
  datasets: [{ label: 'lerobot/pusht', sha256: 'a'.repeat(64), bytes: 1_234_567 }],
  commit: '9cfedd407',
  runner: 'Kaggle T4',
  score: {
    successes: 27,
    episodes: 50,
    rate: 0.54,
    low: 0.404,
    high: 0.67,
    method: 'wilson',
    perTask: [{ task: 'PushT 0', successes: 27, episodes: 50 }],
  },
  failures: [{ mode: 'grasp slipped', count: 4, note: 'cup was wet' }],
  notes: ['The receipt is in the result folder.'],
};

describe('the standalone HTML report', () => {
  it('is one document with inline styling and no request it could make', () => {
    const html = reportHtml(BASE);
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('<style>');
    expect(html).toContain('<svg');
    expect(html).toContain('data-kepler-report="1"');
    expect(html).not.toMatch(/<script\b/i);
    expect(html).not.toMatch(/<link\b/i);
    expect(html).not.toMatch(/https?:\/\//i);
    expect(html).not.toMatch(/\bsrc\s*=/i);
    expect(html).not.toMatch(/url\(/i);
    expect(html).not.toMatch(/@import/i);
  });

  it('prints the exact pins, hashes and counts it was given', () => {
    const html = reportHtml(BASE);
    expect(html).toContain('lerobot/diffusion_pusht');
    expect(html).toContain('mt-2026-12-06');
    expect(html).toContain('046fc281b07dcb97b191aaf3d48b457347f3dabe');
    expect(html).toContain('a'.repeat(64));
    expect(html).toContain('1234567 bytes');
    expect(html).toContain('27 of 50');
    expect(html).toContain('40%–67%');
    expect(html).toContain('PushT 0');
    expect(html).toContain('grasp slipped');
    expect(html).toContain('cup was wet');
    expect(html).toContain('9cfedd407');
    expect(html).toContain('Kaggle T4');
    expect(html).toContain('Verified setup');
  });

  it('escapes markup and script text from every untrusted field', () => {
    const html = reportHtml({
      ...BASE,
      modelId: '<img src=x onerror="alert(1)">',
      benchmark: '</title><script>alert(2)</script>',
      failures: [{ mode: '<b>bold</b>', count: 1, note: 'a & b "quoted"' }],
      notes: ['</code></table><script>alert(3)</script>'],
    });
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<script>alert(2)</script>');
    expect(html).not.toContain('<script>alert(3)</script>');
    expect(html).toContain('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');
    expect(html).toContain('&lt;/title&gt;&lt;script&gt;alert(2)&lt;/script&gt;');
    expect(html).toContain('a &amp; b &quot;quoted&quot;');
    expect(escapeHtml(`<&>"'`)).toBe('&lt;&amp;&gt;&quot;&#39;');
  });

  it('renders a comparison with the paired delta, interval and p', () => {
    const html = reportHtml({
      ...BASE,
      comparison: {
        modelId: 'lerobot/smolvla',
        successes: 20,
        episodes: 50,
        rate: 0.4,
        low: 0.28,
        high: 0.54,
        deltaPoints: -14,
        lowPoints: -29,
        highPoints: 2,
        p: 0.12,
        pairs: 50,
        bOnly: 3,
        aOnly: 10,
        ties: 17,
      },
    });
    expect(html).toContain('lerobot/smolvla');
    expect(html).toContain('-14 points');
    expect(html).toContain('-29 to +2');
    expect(html).toContain('p 0.120');
    expect(html).toContain('only the candidate solved');
  });

  it('produces the same bytes for the same input', () => {
    expect(reportHtml(BASE)).toBe(reportHtml(BASE));
    // There is no clock in the renderer: a different run time cannot change the file.
    expect(reportHtml({ ...BASE, finishedAt: '2020-01-01T00:00:00.000Z' })).not.toBe(reportHtml(BASE));
  });

  it('says what is missing rather than inventing a rate or a task row', () => {
    const html = reportHtml({
      ...BASE,
      score: { successes: 0, episodes: 0, rate: Number.NaN, low: Number.NaN, high: Number.NaN },
      failures: [],
    });
    expect(html).toContain('No per-task rows were supplied.');
    expect(html).toContain('No failure modes were recorded.');
    expect(html).toContain('—');
  });
});
