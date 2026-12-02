// @vitest-environment node
/**
 * Send feedback: the preview is the mail, a long report is truncated out loud, and a build with no
 * address refuses instead of guessing one.
 *
 * The property this file holds is the one K19.18 promises — the preview equals the file — so the mail
 * body is asserted against the same string the preview showed rather than against a retyped copy.
 */
import { describe, expect, it } from 'vitest';
import { addressOf, prepareFeedback } from '../src/main/feedback/send.ts';
import { buildFeedbackBundle } from '../src/main/feedback/bundle.ts';

const bundle = buildFeedbackBundle({
  version: '0.9.0-beta.1',
  commit: 'e588b5cc0',
  platform: 'darwin 25.0.0 x64',
  lastRunId: 'run-abc',
  lastCrashId: null,
  logLines: ['boot', 'key sk-abcdefghijklmnop', 'quit'],
});

describe('the feedback mail', () => {
  it('carries exactly the preview the person read, and nothing is sent by this module', () => {
    const send = prepareFeedback(bundle.preview, { address: 'feedback@example.invalid' });
    expect(send.ok).toBe(true);
    expect(send.preview).toBe(bundle.preview);
    expect(send.preview).not.toContain('sk-abcdefghijklmnop');
    expect(addressOf(send.mailto)).toBe('feedback@example.invalid');
    expect(decodeURIComponent(send.mailto ?? '')).toContain('last crash none');

    // The redaction is the bundle's, and the mail inherits it: a mail that carried the key would be
    // the one thing this whole path exists to prevent.
    expect(decodeURIComponent(send.mailto ?? '')).not.toContain('sk-abcdefghijklmnop');
    expect(send.sentence).toContain('nothing is sent until you press send');
  });

  it('says so when it cuts a long report, instead of sending half of it quietly', () => {
    const long = `${bundle.preview}\n${'x'.repeat(4_000)}`;
    const send = prepareFeedback(long, { address: 'feedback@example.invalid', maxBodyChars: 500 });
    const body = decodeURIComponent(send.mailto ?? '');
    expect(send.ok).toBe(true);
    expect(body).toContain('truncated at 500 characters');
    expect(send.sentence).toContain('the whole report is the file you can attach');
    expect(send.preview).toBe(long);
  });

  it('refuses to invent an address when this build has none', () => {
    const send = prepareFeedback(bundle.preview, { address: null });
    expect(send.ok).toBe(false);
    expect(send.mailto).toBeNull();
    expect(send.sentence).toContain('no feedback address configured');
    expect(send.preview).toBe(bundle.preview);
  });
});
