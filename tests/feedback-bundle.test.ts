// @vitest-environment node
/** The feedback bundle redacts what must not leave and keeps its preview and payload one string. */
import { describe, expect, it } from 'vitest';
import { buildFeedbackBundle } from '../src/main/feedback/bundle.ts';

describe('the feedback bundle', () => {
  it('redacts tokens and returns the preview it would send', () => {
    const bundle = buildFeedbackBundle({
      version: '0.9.0', commit: 'abc1234', platform: 'darwin', lastRunId: 'run-1', lastCrashId: null,
      logLines: ['starting', 'key sk-abcdefghijklmnop', 'header Bearer abcdefghijklmnop', 'done'],
    });
    expect(bundle.preview).not.toContain('sk-abcdefghijklmnop');
    expect(bundle.preview).toContain('[redacted]');
    expect(bundle.secretsRedacted).toBeGreaterThanOrEqual(2);
    expect(bundle.preview).toContain('last run run-1');
    expect(bundle.preview).toContain('last crash none');
  });

  it('keeps only the last two hundred lines', () => {
    const lines = Array.from({ length: 250 }, (_, index) => `line ${index}`);
    const bundle = buildFeedbackBundle({ version: '1', commit: 'c', platform: 'p', lastRunId: null, lastCrashId: null, logLines: lines });
    expect(bundle.preview).not.toContain('line 49');
    expect(bundle.preview).toContain('line 249');
  });
});
