// @vitest-environment node
/**
 * Main may not import the renderer.
 *
 * A4's boundary is one direction: `src/shared/` is the only module both processes may read. The
 * first test proves the scanner can see a renderer import and does not mistake a path in prose for
 * one; the second walks every TypeScript file under `src/main/` and fails with the file and the
 * specifier when one reaches back.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '..');
const MAIN = path.join(ROOT, 'src/main');

const STATIC = /\bfrom\s*['"]([^'"]+)['"]/g;
const DYNAMIC = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
const SIDE_EFFECT = /^\s*import\s*['"]([^'"]+)['"]/gm;
const REQUIRE = /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

/** Every module specifier in a source text, by the four forms this build uses. */
function specifiersIn(source: string): string[] {
  const found = new Set<string>();
  for (const pattern of [STATIC, DYNAMIC, SIDE_EFFECT, REQUIRE]) {
    for (const match of source.matchAll(pattern)) {
      const specifier = match[1];
      if (specifier !== undefined) found.add(specifier);
    }
  }
  return [...found];
}

/** Whether a specifier names the renderer, through a relative path or the `@renderer` alias. */
function reachesRenderer(specifier: string): boolean {
  return (
    specifier === '@renderer' ||
    specifier.startsWith('@renderer/') ||
    specifier.startsWith('renderer/') ||
    specifier.includes('/renderer/') ||
    specifier.includes('src/renderer/')
  );
}

async function sourceFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await sourceFiles(full)));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

describe('main does not reach into the renderer', () => {
  it('sees a renderer import through both the relative path and the alias, and not a path in prose', () => {
    const relative = specifiersIn("import { x } from '../../renderer/src/stations/spatial/kinematics.ts';").filter(
      reachesRenderer,
    );
    expect(relative).toEqual(['../../renderer/src/stations/spatial/kinematics.ts']);

    const alias = specifiersIn("import { store } from '@renderer/state/store.ts';").filter(reachesRenderer);
    expect(alias).toEqual(['@renderer/state/store.ts']);

    const prose = specifiersIn("const file = join(__dirname, '../renderer/index.html');").filter(
      reachesRenderer,
    );
    expect(prose).toEqual([]);
  });

  it('has no module specifier under src/main that reaches src/renderer', async () => {
    const files = await sourceFiles(MAIN);
    // A scan that finds no files is a scan that proves nothing; this tree holds well over fifty.
    expect(files.length).toBeGreaterThan(50);
    const offenders: string[] = [];
    for (const file of files) {
      const source = await readFile(file, 'utf8');
      for (const specifier of specifiersIn(source)) {
        if (reachesRenderer(specifier)) offenders.push(`${path.relative(ROOT, file)}: ${specifier}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
