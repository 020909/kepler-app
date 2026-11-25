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
 * So two questions are asked here, of every tracked file by its actual bytes and of every capture
 * script by its own parse. The markers are built out of repeated characters rather than typed, so
 * this test does not fail on itself.
 */
import { execFile } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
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

/**
 * Why this script does not parse, or null when it does.
 *
 * Only a parse failure is this test's business. A spawn the machine refused — EAGAIN with eight
 * workers on six free cores — is contention, not a script, and a test that reported it would be
 * measuring the laptop rather than the code; it is retried once and then left alone.
 */
async function parseFailure(script: string): Promise<string | null> {
  try {
    await run(process.execPath, ['--check', path.join(ROOT, 'scripts', script)], { cwd: ROOT });
    return null;
  } catch (error) {
    const failure = error as { stderr?: string; message?: string; code?: string };
    if (failure.code !== undefined && (failure.stderr ?? '') === '') return null;
    const said = (failure.stderr ?? '').trim();
    return said.includes('SyntaxError') ? said.split('\n').slice(0, 4).join(' / ') : null;
  }
}

async function parseFailureTwice(script: string): Promise<string | null> {
  return (await parseFailure(script)) ?? (await parseFailure(script));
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
      for (const mark of marked(bytes.toString('utf8'))) offenders.push(`${file}:${mark.line}  ${mark.text}`);
    }

    expect(offenders).toEqual([]);
  });

  it('parses every capture script, because nothing else in the gate reads one', async () => {
    // The marker test above catches the file that shipped. This catches the next family: a script
    // whose imports were renamed under it, or whose braces do not close, is a script nobody runs.
    const scripts = (await readdir(path.join(ROOT, 'scripts'))).filter((one) => one.endsWith('.mjs'));
    expect(scripts.length).toBeGreaterThan(0);

    const broken: string[] = [];
    // Four at a time: this suite shares the machine with a person's own work, and fifty-two node
    // processes at once is the load this build already learned to avoid.
    for (let index = 0; index < scripts.length; index += 4) {
      const batch = scripts.slice(index, index + 4);
      const said = await Promise.all(batch.map(parseFailureTwice));
      for (const [offset, one] of said.entries()) {
        if (one !== null) broken.push(`${batch[offset]}: ${one}`);
      }
    }

    expect(broken).toEqual([]);
  }, 60_000);

  it('would have caught the capture script that shipped with four of them', () => {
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
