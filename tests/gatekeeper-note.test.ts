/**
 * K18.4: the first-run Gatekeeper note, in the app and in `INSTALL.md`.
 *
 * The dialog macOS shows for an unsigned build names a version and no repository, so the only
 * thing that can help a person is a sentence telling them where the button is. This test holds
 * both copies to the same three facts — the dialog's complaint, the settings path, and the button
 * — because a copy that drifts from the doc is worse than no copy: it sends someone to a screen
 * that does not have what it says is there.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const app = readFileSync('src/renderer/src/stations/adopt/FirstLaunch.tsx', 'utf8');
const install = readFileSync('INSTALL.md', 'utf8');

/** The sentence the in-app note renders, with JSX whitespace and entities flattened. */
const rendered = app
  .slice(app.indexOf('data-adopt-unsigned'), app.indexOf('</p>', app.indexOf('data-adopt-unsigned')))
  .replace(/\{[^}]*\}/g, ' ')
  .replace(/\s+/g, ' ');

describe('the Gatekeeper note', () => {
  it('is rendered on the first-launch screen', () => {
    expect(app).toContain('className="adopt-unsigned"');
    expect(rendered).toContain('unsigned');
  });

  it('names the settings path and the button, in the app and in INSTALL.md', () => {
    for (const copy of [rendered, install.replace(/\s+/g, ' ')]) {
      expect(copy).toContain('Privacy');
      expect(copy).toContain('Open Anyway');
    }
  });

  it('says why it is unsigned, rather than only that it is', () => {
    // The same reason in two vocabularies: the app names signing, the doc names the account it
    // would take to sign. Either is a why; a bare "this build is unsigned" is not.
    expect(rendered).toMatch(/code signing|certificate|developer account/);
    expect(install).toMatch(/code signing|certificate|developer account/);
  });

  it('sends a person to nothing else: no repository URL, no support address to guess', () => {
    expect(rendered).not.toMatch(/https?:\/\//);
  });
});
