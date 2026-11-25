// @vitest-environment node
/**
 * A conflict marker that reaches `main` is a file nothing ran.
 *
 * `scripts/capture-data-diff.mjs` shipped with four unresolved blocks in it — eight markers, twelve
 * counting the separators — because a capture script is not type-checked, not imported by the build
 * and not run by the suite, so every gate was green while the script could not be parsed at all.
 * The hole was in the landing process rather than in that one file: nothing anywhere asked whether
 * the text of a tracked file was a file or the middle of a merge.
 *
 * This is that question, asked of every tracked file by its actual bytes. The markers are built out
 * of repeated characters rather than typed, so this test does not fail on itself.
 */
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';

const run = promisify(execFile);
const ROOT = path.resolve(import.meta.dirname, '..');

const OPEN = '<'.repeat(7);
const BASE = '='.repeat(7);
const CLOSE = '>'.repeat(7);

interface Marked {
  readonly line: number;
  readonly text: string;
}

/** Every line of a file that is a merge marker, by 1-based line number. */
export function marked(text: string): Marked[] {
  const found: Marked[] = [];
  for (const [index, line] of text.split('\n').entries()) {
    if (line.startsWith(OPEN) || line === BASE || line.startsWith(CLOSE)) {
      found.push({ line: index + 1, text: line.slice(0, 48) });
    }
  }
  return found;
}

async function tracked(): Promise<string[]> {
  const { stdout } = await run('git', ['ls-files', '-z'], { cwd: ROOT, maxBuffer: 32 * 1024 * 1024 });
  return stdout.split('\0').filter((one) => one !== '');
}

describe('no tracked file is the middle of a merge', () => {
  it('holds no conflict marker in any file git tracks', async () => {
    const files = await tracked();
    expect(files.length).toBeGreaterThan(0);

    const offenders: string[] = [];
    for (const file of files) {
      let bytes: Buffer;
      try {
        bytes = await readFile(path.join(ROOT, file));
      } catch {
        // A file tracked but absent from this working tree is not this test's business; the gate
        // runs on a checkout, where every tracked file is present.
        continue;
      }
      if (bytes.includes(0)) continue;
      const found = marked(bytes.toString('utf8'));
      for (const mark of found) offenders.push(`${file}:${mark.line}  ${mark.text}`);
    }

    expect(offenders).toEqual([]);
  });

  it('would have caught the capture script that shipped with four of them', async () => {
    const broken = [
      'const a = 1;',
      `${OPEN} HEAD`,
      'const b = 2;',
      BASE,
      'const b = 3;',
      `${CLOSE} origin/main`,
      'const c = 4;',
    ].join('\n');
    expect(marked(broken)).toEqual([
      { line: 2, text: `${OPEN} HEAD` },
      { line: 4, text: BASE },
      { line: 6, text: `${CLOSE} origin/main` },
    ]);
    expect(marked('const c = 4;\n')).toEqual([]);
  });
});
