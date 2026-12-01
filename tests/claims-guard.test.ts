// @vitest-environment node
/**
 * The claims guard.
 *
 * The beta's value is that it says less than the competition and proves what it says. One
 * stray supports-any-robot line in a renderer string undoes that, so the phrases this plan
 * forbids are a test rather than a style note. The scan covers the copy that ships: the
 * renderer's strings and the public documents. The plan, the claims document and the
 * limitations document are exempt because they quote the bans to forbid them, and the
 * research reports are exempt because they are evidence about the field, not copy. A line
 * that genuinely needs a banned phrase carries `claims-guard:allow` and a reason.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '..');

/** The four phrases the release note and the landing page may not use. */
const BANNED = ['supports any robot', 'physics verified', 'safe to deploy', 'production ready'];

/** Every banned phrase in a text, with the line it sits on. */
export function bannedIn(text: string): { phrase: string; line: number; text: string }[] {
  const found: { phrase: string; line: number; text: string }[] = [];
  const lines = text.split('\n');
  lines.forEach((line, index) => {
    if (line.includes('claims-guard:allow')) return;
    const lower = line.toLowerCase();
    for (const phrase of BANNED) {
      if (lower.includes(phrase)) found.push({ phrase, line: index + 1, text: line.trim().slice(0, 160) });
    }
  });
  return found;
}

const EXEMPT = new Set([
  'LAUNCH-PLAN.md',
  'claims.md',
  'limitations.md',
  'beta-scope.md',
  'landscape-2026-12.md',
  'duplication.md',
]);

/** The copy that ships, as paths relative to the repository root. */
const COPY_FILES = ['README.md', 'INSTALL.md'] as const;
const COPY_DIRS = ['src/renderer/src', 'site', 'docs'] as const;

async function walk(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'research') continue;
      files.push(...(await walk(full)));
    } else if (entry.isFile() && /\.(ts|tsx|css|html|md)$/.test(entry.name)) {
      if (!EXEMPT.has(entry.name)) files.push(full);
    }
  }
  return files;
}

describe('the copy does not make a claim the beta cannot keep', () => {
  it('catches a banned phrase and leaves a permitted sentence alone', () => {
    expect(bannedIn('Kepler supports any robot you give it')).toHaveLength(1);
    expect(bannedIn('Four domains import and simulate in MuJoCo')).toEqual([]);
    expect(bannedIn('not their physics verified badge  <!-- claims-guard:allow: quoted prohibition -->')).toEqual([]);
  });

  it('finds no banned phrase in the copy that ships', async () => {
    const files: string[] = [];
    for (const file of COPY_FILES) {
      files.push(path.join(ROOT, file));
    }
    for (const dir of COPY_DIRS) {
      try {
        files.push(...(await walk(path.join(ROOT, dir))));
      } catch {
        // A directory that does not exist yet is a surface not built yet, not a pass.
      }
    }
    const offenders: string[] = [];
    for (const file of files) {
      let source: string;
      try {
        source = await readFile(file, 'utf8');
      } catch {
        continue;
      }
      for (const hit of bannedIn(source)) {
        offenders.push(`${path.relative(ROOT, file)}:${hit.line} ${hit.phrase}`);
      }
    }
    expect(files.length).toBeGreaterThan(50);
    expect(offenders).toEqual([]);
  });
});
