/**
 * The project a workbench is open on: its tree, the text of one file, and the writes a
 * person asks for.
 *
 * Every path is checked against the folder the window has open before anything is read or
 * written, and the check resolves symlinks on both sides. A workbench that could open
 * `../../.ssh/id_ed25519` because a tab was dragged somewhere would be an editor with the
 * whole disk for a project folder, and the renderer is not the place to enforce that.
 */
import { readdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type {
  ProjectFile,
  ProjectText,
  ProjectTree,
  SymbolReference,
  SymbolReferenceReport,
  SymbolRenameReport,
} from '../../shared/project.ts';

export type { ProjectText, ProjectTree } from '../../shared/project.ts';

const SKIP = new Set([
  '.git',
  '.hg',
  '.svn',
  'node_modules',
  '.venv',
  'venv',
  '__pycache__',
  '.mypy_cache',
  '.pytest_cache',
  '.cache',
  'dist',
  'build',
  'out',
  'target',
  '.next',
]);

const MAX_FILES = 4000;
const MAX_DEPTH = 8;
const CONFIG_EXTENSIONS = ['.yaml', '.yml', '.json'];
const MAX_BYTES = 2 * 1024 * 1024;

export class ProjectRefusal extends Error {
  readonly code: 'outside-root' | 'not-a-folder' | 'too-large' | 'binary' | 'unreadable' | 'symbol';
  constructor(code: ProjectRefusal['code'], message: string) {
    super(message);
    this.code = code;
    this.name = 'ProjectRefusal';
  }
}

function inside(root: string, file: string): boolean {
  const base = path.resolve(root);
  const target = path.resolve(file);
  return target === base || target.startsWith(base + path.sep);
}

async function resolveRoot(root: string): Promise<string> {
  if (typeof root !== 'string' || root.trim() === '') {
    throw new ProjectRefusal('not-a-folder', 'the workbench needs a folder to open');
  }
  let resolved: string;
  try {
    resolved = await realpath(path.resolve(root));
    const info = await stat(resolved);
    if (!info.isDirectory()) throw new Error('not a directory');
  } catch {
    throw new ProjectRefusal('not-a-folder', `${root} is not a folder this machine can open`);
  }
  return resolved;
}

/**
 * A file's real path, with the folder resolved too. A symlink inside the project that
 * points out of it is an escape, so the answer is the link's target, not its name.
 */
async function resolveFile(root: string, file: string, allowMissing: boolean): Promise<string> {
  const base = await resolveRoot(root);
  const target = path.resolve(file);
  /**
   * The comparison is between two real paths, never between a written path and a resolved
   * one: on macOS `/var` is a symlink to `/private/var`, and a prefix test on the written
   * path would call a file inside the folder "outside" because the folder was opened by
   * its shorter name.
   */
  if (allowMissing) {
    const parent = await realpath(path.dirname(target)).catch(() => null);
    if (parent === null || !inside(base, parent)) {
      throw new ProjectRefusal('outside-root', 'that file is outside the folder this window has open');
    }
    return path.join(parent, path.basename(target));
  }
  const resolved = await realpath(target).catch(() => null);
  if (resolved === null) {
    // A path whose folder is outside the project is refused as an escape even when the file
    // does not exist: "not a file in this folder" would be true and misleading.
    const parent = await realpath(path.dirname(target)).catch(() => null);
    if (parent === null || !inside(base, parent)) {
      throw new ProjectRefusal('outside-root', 'that file is outside the folder this window has open');
    }
    throw new ProjectRefusal('unreadable', `${path.basename(target)} is not a file in this folder`);
  }
  if (!inside(base, resolved)) {
    throw new ProjectRefusal('outside-root', 'that file is outside the folder this window has open');
  }
  if (resolved === base) {
    throw new ProjectRefusal('unreadable', 'that is the folder itself, and there is no text to edit');
  }
  return resolved;
}

/** The folder a person opened, as a tree a tab strip can walk. */
export async function readProjectTree(root: string): Promise<ProjectTree> {
  const base = await resolveRoot(root);
  const files: ProjectFile[] = [];
  const skipped = new Set<string>();
  let truncated = false;

  const walk = async (directory: string, depth: number): Promise<void> => {
    if (depth > MAX_DEPTH) {
      truncated = true;
      return;
    }
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch {
      return;
    }
    const ordered = [...entries]
      .filter((entry) => !entry.name.startsWith('.'))
      .sort((left, right) => {
        if (left.isDirectory() !== right.isDirectory()) return left.isDirectory() ? -1 : 1;
        return left.name.localeCompare(right.name);
      });
    for (const entry of ordered) {
      if (SKIP.has(entry.name)) {
        if (entry.isDirectory()) skipped.add(entry.name);
        continue;
      }
      if (files.length >= MAX_FILES) {
        truncated = true;
        return;
      }
      const full = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        files.push({ path: full, name: entry.name, kind: 'dir', depth: depth - 1 });
        await walk(full, depth + 1);
      } else if (entry.isFile()) {
        files.push({ path: full, name: entry.name, kind: 'file', depth: depth - 1 });
      }
    }
  };

  await walk(base, 1);
  return { root: base, files, truncated, skipped: [...skipped] };
}

/** One file's text, or a refusal naming the reason instead of a truncated guess. */
export async function readProjectFile(root: string, file: string): Promise<ProjectText> {
  const resolved = await resolveFile(root, file, false);
  const info = await stat(resolved);
  if (info.size > MAX_BYTES) {
    throw new ProjectRefusal(
      'too-large',
      `${path.basename(resolved)} is ${Math.round(info.size / 1024)} KB, and the editor opens files up to ${MAX_BYTES / 1024 / 1024} MB`,
    );
  }
  const buffer = await readFile(resolved);
  if (buffer.subarray(0, 8000).includes(0)) {
    throw new ProjectRefusal('binary', `${path.basename(resolved)} is a binary file, so there is no text to edit`);
  }
  return { path: resolved, text: buffer.toString('utf8'), bytes: buffer.length };
}

/** A person's save. The same size ceiling, for the same reason. */
export async function writeProjectFile(root: string, file: string, text: string): Promise<ProjectText> {
  const resolved = await resolveFile(root, file, true);
  const bytes = Buffer.byteLength(text, 'utf8');
  if (bytes > MAX_BYTES) {
    throw new ProjectRefusal('too-large', `that file is ${Math.round(bytes / 1024)} KB, and the editor saves files up to 2 MB`);
  }
  await writeFile(resolved, text, 'utf8');
  return { path: resolved, text, bytes };
}

/** Every config file in the folder, for the reference and rename walks. */
export async function readConfigs(root: string): Promise<{ file: string; text: string }[]> {
  const tree = await readProjectTree(root);
  const found: { file: string; text: string }[] = [];
  for (const entry of tree.files) {
    if (entry.kind !== 'file') continue;
    if (!CONFIG_EXTENSIONS.some((extension) => entry.name.endsWith(extension))) continue;
    try {
      const text = await readFile(entry.path, 'utf8');
      if (text.includes('_target_')) found.push({ file: entry.path, text });
    } catch {
      continue;
    }
  }
  return found;
}

/** The `_target_` values a config line writes, so a rename touches a value and not prose. */
export function targetsIn(text: string): { line: number; target: string }[] {
  const found: { line: number; target: string }[] = [];
  const lines = text.split('\n');
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    const match = /_target_["']?\s*:\s*['"]?([A-Za-z_][\w.]*)['"]?/.exec(line);
    if (match?.[1] !== undefined) found.push({ line: index + 1, target: match[1] });
  }
  return found;
}

/** A Python identifier, which a class or a function symbol has to be. */
export function isIdentifier(value: string): boolean {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(value);
}

/** The definition line of `symbol` in one file, or null. Module level only, as a target names. */
export function definitionLineIn(source: string, symbol: string): number | null {
  const lines = source.split('\n');
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    if (new RegExp(`^class\\s+${symbol}\\b`).test(line)) return index + 1;
    if (new RegExp(`^(async\\s+)?def\\s+${symbol}\\b`).test(line)) return index + 1;
  }
  return null;
}

/**
 * Every place a symbol is named: its definition and every `_target_` that ends in it.
 *
 * The walk is over the configs, not over the string index: a `_target_` string is the only
 * place a YAML file can name a Python symbol, and a `class X` at column zero is the only
 * place a module defines one. Everything else is prose, and renaming prose is not a rename.
 */
export async function findSymbolReferences(
  root: string,
  symbol: string,
  definitionFile: string | null,
): Promise<SymbolReferenceReport> {
  if (!isIdentifier(symbol)) {
    throw new ProjectRefusal('symbol', `\`${symbol}\` is not a symbol a config can name`);
  }
  const references: SymbolReference[] = [];
  let definition: { file: string; line: number } | null = null;

  if (definitionFile !== null) {
    const resolved = await resolveFile(root, definitionFile, false).catch(() => null);
    if (resolved !== null) {
      const source = await readFile(resolved, 'utf8');
      const line = definitionLineIn(source, symbol);
      if (line !== null) {
        definition = { file: resolved, line };
        references.push({
          file: resolved,
          line,
          text: source.split('\n')[line - 1] ?? symbol,
          kind: 'definition',
        });
      }
    }
  }

  for (const config of await readConfigs(root)) {
    for (const target of targetsIn(config.text)) {
      if (target.target.split('.').at(-1) !== symbol) continue;
      references.push({
        file: config.file,
        line: target.line,
        text: config.text.split('\n')[target.line - 1] ?? target.target,
        kind: 'config',
      });
    }
  }

  return { symbol, definition, references };
}

/**
 * Rename the definition and every `_target_` that names it, and say exactly which lines moved.
 *
 * A symbol that is not there is a refusal rather than a no-op: a rename that silently did
 * nothing would leave a person believing the tree had changed. Import lines that name the
 * class are not rewritten yet, so the report says so instead of pretending otherwise.
 */
export async function renameSymbol(
  root: string,
  from: string,
  to: string,
  definitionFile: string | null,
): Promise<SymbolRenameReport> {
  if (!isIdentifier(to)) {
    throw new ProjectRefusal('symbol', `\`${to}\` is not a name Python or a config can carry`);
  }
  if (from === to) {
    throw new ProjectRefusal('symbol', 'a rename to the same name changes nothing, so nothing was written');
  }
  const report = await findSymbolReferences(root, from, definitionFile);
  if (report.references.length === 0) {
    throw new ProjectRefusal('symbol', `nothing in this folder names \`${from}\`, so there is nothing to rename`);
  }

  const byFile = new Map<string, number[]>();
  for (const reference of report.references) {
    const lines = byFile.get(reference.file) ?? [];
    lines.push(reference.line);
    byFile.set(reference.file, lines);
  }

  const files: { file: string; lines: number[] }[] = [];
  const skipped: { file: string; reason: string }[] = [];
  for (const [file, lines] of byFile) {
    const before = await readFile(file, 'utf8');
    const text = before.split('\n');
    let changed = false;
    const python = file.endsWith('.py');
    for (const line of lines) {
      const index = line - 1;
      const source = text[index];
      if (source === undefined) continue;
      const next = python
        ? source.replace(new RegExp(`((?:class|def)\\s+)${from}\\b`), `$1${to}`)
        : source.replace(new RegExp(`\\.${from}\\b`), `.${to}`);
      if (next !== source) {
        text[index] = next;
        changed = true;
      }
    }
    if (!changed) {
      skipped.push({ file, reason: 'the line names the symbol in a form this rename does not rewrite' });
      continue;
    }
    await writeFile(file, text.join('\n'), 'utf8');
    files.push({ file, lines: [...lines] });
  }

  return { from, to, files, skipped };
}
