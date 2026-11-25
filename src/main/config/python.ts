/**
 * Where a `_target_` symbol actually lives.
 *
 * A config names `diffusion_policy.workspace.train_diffusion_unet_image_workspace.TrainDiffusionUnetImageWorkspace`
 * and a person needs the file and the line, because the next thing they do is read
 * the class. This walks the checkout once per search and answers with the definition
 * site, or with the reason it could not find one.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const SKIP = new Set(['.git', 'node_modules', '__pycache__', '.venv', 'venv', 'build', 'dist', '.mypy_cache']);

export interface Definition {
  readonly file: string;
  readonly line: number;
  readonly kind: 'class' | 'def';
}

async function pythonFiles(root: string): Promise<string[]> {
  const found: string[] = [];
  const walk = async (directory: string): Promise<void> => {
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.') || SKIP.has(entry.name)) continue;
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.isFile() && entry.name.endsWith('.py')) found.push(full);
    }
  };
  await walk(root);
  return found;
}

/**
 * The definition site of one symbol. A line that starts at column zero with `class`
 * or `def` is a module level definition; anything indented is a method, which is not
 * what a `_target_` can name.
 */
export function definitionIn(source: string, symbol: string): { line: number; kind: 'class' | 'def' } | null {
  const lines = source.split('\n');
  const classPattern = new RegExp(`^class\\s+${symbol}\\b`);
  const defPattern = new RegExp(`^(async\\s+)?def\\s+${symbol}\\b`);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    if (classPattern.test(line)) return { line: index + 1, kind: 'class' };
    if (defPattern.test(line)) return { line: index + 1, kind: 'def' };
  }
  return null;
}

/** The module path a target names, so a nested symbol is not searched for at the top. */
export function splitTarget(target: string): { module: string; symbol: string } {
  const parts = target.split('.').filter(Boolean);
  const symbol = parts.pop() ?? '';
  return { module: parts.join('.'), symbol };
}

export async function locateSymbol(roots: readonly string[], module: string, symbol: string): Promise<Definition | null> {
  const relative = module.split('.').join(path.sep);
  for (const root of roots) {
    const direct = path.join(root, `${relative}.py`);
    const atInit = path.join(root, relative, '__init__.py');
    for (const candidate of [direct, atInit]) {
      let source: string;
      try {
        source = await readFile(candidate, 'utf8');
      } catch {
        continue;
      }
      const found = definitionIn(source, symbol);
      if (found) return { file: candidate, line: found.line, kind: found.kind };
    }
  }
  return null;
}

/** A last resort when the module path does not map onto a file: scan everything. */
export async function scanForSymbol(roots: readonly string[], symbol: string): Promise<Definition | null> {
  for (const root of roots) {
    for (const file of await pythonFiles(root)) {
      let source: string;
      try {
        source = await readFile(file, 'utf8');
      } catch {
        continue;
      }
      const found = definitionIn(source, symbol);
      if (found) return { file, line: found.line, kind: found.kind };
    }
  }
  return null;
}
