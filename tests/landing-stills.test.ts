// @vitest-environment node
/** The landing page and its three stills exist as files, not only as markup. */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '..');
describe('the landing stills', () => {
  it('ships the three images the page names', () => {
    for (const name of ['loop-empty.png', 'train.png', 'record.png']) {
      expect(existsSync(path.join(ROOT, 'site', 'stills', name)), name).toBe(true);
    }
  });
});
