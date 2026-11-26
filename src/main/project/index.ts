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
import type { ProjectFile, ProjectText, ProjectTree } from '../../shared/project.ts';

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
