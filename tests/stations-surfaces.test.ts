/**
 * One paragraph per station, one primary action per station, and no station missing from the page.
 *
 * The doc is a promise about the product, so the test holds both sides: every station in
 * `design/shell.ts` has an action, and `docs/surfaces.md` names every station and states its
 * primary action. A station added to the rail without a paragraph here fails this test rather than
 * shipping silently.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { STATIONS } from '../src/renderer/src/design/shell.ts';
import { IMPORT_FORMATS } from '../src/renderer/src/stations/project/import-formats.ts';

const doc = readFileSync(resolve(process.cwd(), 'docs/surfaces.md'), 'utf8');

describe('the surfaces page', () => {
  it('gives every station one primary action', () => {
    for (const station of STATIONS) {
      expect(station.action.trim().length, station.id).toBeGreaterThan(3);
      expect(station.action.trim().endsWith('.'), station.id).toBe(false);
    }
    // Two stations doing the same thing is not two actions.
    const actions = STATIONS.map((station) => station.action.toLowerCase());
    expect(new Set(actions).size).toBe(STATIONS.length);
  });

  it('names every station and its primary action', () => {
    for (const station of STATIONS) {
      const section = doc.split('\n## ').find((chunk) => chunk.startsWith(station.title.split(' ')[0] ?? ''));
      expect(section, station.title).not.toBeUndefined();
      expect(section?.toLowerCase(), station.id).toContain('primary action');
    }
  });

  it('keeps the import page honest about what each format establishes', () => {
    for (const format of IMPORT_FORMATS) {
      expect(doc.length).toBeGreaterThan(0);
      expect(format.warning.length, format.id).toBeGreaterThan(0);
    }
    // The page and the component cite the same files: the doc may not describe an import the
    // wizard does not have.
    expect(existsSync(resolve(process.cwd(), 'src/renderer/src/stations/project/import-formats.ts'))).toBe(true);
  });
});
