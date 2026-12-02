// @vitest-environment node
/**
 * The claims guard.
 *
 * The beta's value is that it says less than the competition and proves what it says. One
 * stray supports-any-robot line in a renderer string undoes that, so the phrases the product
 * forbids are a test rather than a style note. The list lives in `docs/claims.md`, in the
 * block the document marks, so the document and the check cannot drift: editing the list
 * edits the guard. The scan covers the copy that ships; the plan, the claims document, the
 * limitations document and the research reports are exempt because they quote the bans to
 * forbid them. A line that genuinely needs a phrase carries `claims-guard:allow` and a reason.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '..');

/** The four phrases, read from the document that explains them. */
async function bannedPhrases(): Promise<string[]> {
  const claims = await readFile(path.join(ROOT, 'docs', 'claims.md'), 'utf8');
  const block = /<!-- banned-phrases:start -->([\s\S]*?)<!-- banned-phrases:end -->/.exec(claims)?.[1];
  if (block === undefined) throw new Error('docs/claims.md has no banned-phrases block, so the guard has no list');
  const phrases = block
    .split('\n')
    .map((line) => line.replace(/^-\s*/, '').trim().toLowerCase())
    .filter((line) => line.length > 0);
  if (phrases.length < 4) throw new Error(`docs/claims.md lists ${phrases.length} banned phrases, fewer than the four the beta keeps`);
  return phrases;
}

/** Every banned phrase in a text, with the line it sits on. */
export function bannedIn(text: string, phrases: readonly string[]): { phrase: string; line: number; text: string }[] {
  const found: { phrase: string; line: number; text: string }[] = [];
  const lines = text.split('\n');
  lines.forEach((line, index) => {
    if (line.includes('claims-guard:allow')) return;
    const lower = line.toLowerCase();
    for (const phrase of phrases) {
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
  it('reads the list from the claims document and catches a banned phrase', async () => {
    const phrases = await bannedPhrases();
    expect(bannedIn('Kepler supports any robot you give it', phrases)).toHaveLength(1);
    expect(bannedIn('Four domains import and simulate in MuJoCo', phrases)).toEqual([]);
    expect(bannedIn('not their physics verified badge  <!-- claims-guard:allow: quoted prohibition -->', phrases)).toEqual([]);
  });

  it('finds no banned phrase in the copy that ships', async () => {
    const phrases = await bannedPhrases();
    const files: string[] = [];
    for (const file of COPY_FILES) files.push(path.join(ROOT, file));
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
      for (const hit of bannedIn(source, phrases)) {
        offenders.push(`${path.relative(ROOT, file)}:${hit.line} ${hit.phrase}`);
      }
    }
    expect(files.length).toBeGreaterThan(50);
    expect(offenders).toEqual([]);
  });
});

/**
 * K8.15: the comparison is an *engine difference*, never a verification.
 *
 * The surface that could lie here is the one that compares two runs and prints a verdict, so the
 * label is asserted on all three places it could be dropped: the module that builds the report, the
 * panel that draws it, and the document that explains it. The literal `solver variant, not a second
 * engine` is the label; a screen or a sentence that omits it is the claim this chunk must not make.
 */
describe('the cross-simulator comparison is labelled and never a verification', () => {
  const SURFACES = ['src/main/sim/cross-sim.ts', 'src/renderer/src/stations/compare/CrossSimPanel.tsx', 'docs/cross-sim.md'] as const;

  it('carries the label on the module, the panel and the document', async () => {
    const shared = await readFile(path.join(ROOT, 'src/shared/simulator-cross-sim.ts'), 'utf8');
    expect(shared.toLowerCase()).toContain('solver variant, not a second engine');
    for (const surface of SURFACES) {
      const source = await readFile(path.join(ROOT, surface), 'utf8');
      // The module and the panel print the label through the one constant, so either the literal or
      // the constant it comes from has to be in the file; a surface with neither cannot say it.
      expect(source.toLowerCase()).toMatch(/solver variant, not a second engine|solver_variant_label/);
      expect(source.toLowerCase()).not.toContain('physics verified');
    }
  });

  it('never labels the comparison a second engine or a verification', async () => {
    const module = await readFile(path.join(ROOT, 'src/main/sim/cross-sim.ts'), 'utf8');
    expect(module).toContain("kind: 'solver-variant'");
    expect(module).not.toMatch(/kind:\s*'second-engine'/);
    const document = await readFile(path.join(ROOT, 'docs/cross-sim.md'), 'utf8');
    expect(document).toMatch(/not\s+a\s+second\s+engine|not a second engine/i);
    // The document has to say what the comparison cannot show, not only what it measured.
    expect(document).toContain('What this does not prove');
  });

  it('reads the banned phrase list over the document like any other copy', async () => {
    const phrases = await bannedPhrases();
    const document = await readFile(path.join(ROOT, 'docs/cross-sim.md'), 'utf8');
    expect(bannedIn(document, phrases)).toEqual([]);
  });
});
