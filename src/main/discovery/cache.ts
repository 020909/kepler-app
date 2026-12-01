import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type { WorkspaceReport } from '../../shared/workspace.ts';
import type { LiveProbeResult } from '../../shared/live-probe.ts';

const run = promisify(execFile);
const CACHE_VERSION = 1;
const FINGERPRINT_MAX_FILES = 4_000;
const FINGERPRINT_MAX_DEPTH = 8;
const IGNORED = new Set(['.git', '.kepler', 'node_modules', '.venv', 'venv', '__pycache__', '.cache']);

/** Where the cache lives under the application's own data directory. */
export const WORKSPACE_CACHE_DIR = 'workspace-cache';

/** The stable identity of one project: its real path and its git root commit, when it has one. */
export interface ProjectIdentity {
  /** The real absolute path, symlinks resolved. */
  readonly root: string;
  /** The git HEAD commit, or null when the folder is not a repository. */
  readonly git: string | null;
}

interface CacheEntry {
  readonly version: typeof CACHE_VERSION;
  readonly identity: ProjectIdentity;
  readonly signature: string;
  readonly cachedAt: string;
  readonly report: WorkspaceReport;
}

export type WorkspaceCacheRead =
  | { readonly state: 'hit'; readonly report: WorkspaceReport; readonly cachedAt: string; readonly identity: ProjectIdentity }
  | { readonly state: 'miss'; readonly reason: string }
  | { readonly state: 'stale'; readonly reason: string; readonly cachedAt: string; readonly identity: ProjectIdentity };

export interface WorkspaceCacheWrite {
  readonly file: string;
  readonly identity: ProjectIdentity;
  readonly signature: string;
}

interface ProbeEntry {
  readonly version: 1;
  readonly identity: ProjectIdentity;
  readonly cachedAt: string;
  readonly probe: LiveProbeResult;
}

export type ProbeCacheRead =
  | { readonly state: 'hit'; readonly probe: LiveProbeResult; readonly cachedAt: string }
  | { readonly state: 'miss'; readonly reason: string }
  | { readonly state: 'stale'; readonly reason: string; readonly cachedAt: string };

async function gitHead(root: string): Promise<string | null> {
  try {
    const { stdout } = await run('git', ['rev-parse', 'HEAD'], { cwd: root });
    const value = stdout.trim();
    return value === '' ? null : value;
  } catch {
    return null;
  }
}

/** Resolve the real path and the git head; a missing folder throws rather than being cached. */
export async function projectIdentity(root: string): Promise<ProjectIdentity> {
  const resolved = await realpath(path.resolve(root));
  return { root: resolved, git: await gitHead(resolved) };
}

/**
 * A content-free fingerprint: every file's path, mtime and size, hashed.
 *
 * The cache exists to avoid parsing, not to avoid walking. A walk of the same bounded project is
 * what notices a new manifest, a removed URDF or a changed info file; the git head on the identity
 * is what notices a checkout. The cache directory is outside the project and the `.kepler` sidecar
 * is ignored, so writing either does not invalidate the other.
 */
export async function fingerprintProject(root: string): Promise<string> {
  const entries: string[] = [];
  const queue: { readonly directory: string; readonly depth: number }[] = [{ directory: path.resolve(root), depth: 0 }];
  let files = 0;
  let truncated = false;
  while (queue.length > 0 && !truncated) {
    const next = queue.shift();
    if (next === undefined) break;
    let listing;
    try {
      listing = await readdir(next.directory, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of listing) {
      if (truncated) break;
      if (entry.name.startsWith('.') || IGNORED.has(entry.name)) continue;
      const full = path.join(next.directory, entry.name);
      if (entry.isDirectory()) {
        if (next.depth < FINGERPRINT_MAX_DEPTH) queue.push({ directory: full, depth: next.depth + 1 });
        continue;
      }
      if (!entry.isFile()) continue;
      files += 1;
      if (files > FINGERPRINT_MAX_FILES) {
        truncated = true;
        break;
      }
      try {
        const info = await stat(full);
        entries.push(`${path.relative(root, full)}\u0000${info.mtimeMs}\u0000${info.size}`);
      } catch {
        entries.push(`${path.relative(root, full)}\u0000unreadable`);
      }
    }
  }
  entries.sort();
  if (truncated) entries.push('\u0000truncated');
  return createHash('sha256').update(entries.join('\n')).digest('hex');
}

function keyOf(identity: ProjectIdentity): string {
  return createHash('sha256').update(`${identity.root}\u0000${identity.git ?? ''}`).digest('hex');
}

/** The workspace cache. It never writes into the project; the sidecar is a separate explicit call. */
export class WorkspaceCache {
  /** The app-data directory for cache files. */
  readonly directory: string;

  constructor(directory: string) {
    this.directory = path.resolve(directory);
  }

  private fileFor(identity: ProjectIdentity): string {
    return path.join(this.directory, `workspace-${keyOf(identity)}.json`);
  }

  private probeFileFor(identity: ProjectIdentity): string {
    return path.join(this.directory, `probe-${keyOf(identity)}.json`);
  }

  /** Read a cache entry, or say why it is missing or stale. */
  async read(root: string): Promise<WorkspaceCacheRead> {
    let identity: ProjectIdentity;
    try {
      identity = await projectIdentity(root);
    } catch (error) {
      return { state: 'miss', reason: `the project could not be resolved: ${(error as Error).message}` };
    }
    const file = this.fileFor(identity);
    let raw: string;
    try {
      raw = await readFile(file, 'utf8');
    } catch {
      return { state: 'miss', reason: 'no cache entry for this project identity' };
    }
    let entry: CacheEntry;
    try {
      entry = JSON.parse(raw) as CacheEntry;
    } catch (error) {
      return { state: 'miss', reason: `the cache entry is not JSON: ${(error as Error).message}` };
    }
    if (entry.version !== CACHE_VERSION || entry.identity.root !== identity.root || entry.identity.git !== identity.git) {
      return { state: 'miss', reason: 'the cache entry belongs to another identity or format' };
    }
    const signature = await fingerprintProject(identity.root);
    if (signature !== entry.signature) {
      return { state: 'stale', reason: 'a file under the project changed since the cache was written', cachedAt: entry.cachedAt, identity };
    }
    return { state: 'hit', report: entry.report, cachedAt: entry.cachedAt, identity };
  }

  /** Write the report for this identity, atomically, into app data. */
  async write(root: string, report: WorkspaceReport): Promise<WorkspaceCacheWrite> {
    const identity = await projectIdentity(root);
    const signature = await fingerprintProject(identity.root);
    const file = this.fileFor(identity);
    const temporary = `${file}.${process.pid}.part`;
    const entry: CacheEntry = {
      version: CACHE_VERSION,
      identity,
      signature,
      cachedAt: new Date().toISOString(),
      report,
    };
    await mkdir(this.directory, { recursive: true });
    await writeFile(temporary, `${JSON.stringify(entry, null, 2)}\n`, 'utf8');
    await rename(temporary, file);
    return { file, identity, signature };
  }

  /** Remove this project's cache entry; a miss is not an error. */
  async clear(root: string): Promise<void> {
    const identity = await projectIdentity(root);
    await rm(this.fileFor(identity), { force: true });
  }

  /** Attach one live-probe result to the same project identity as the workspace report. */
  async writeProbe(root: string, probe: LiveProbeResult): Promise<{ readonly file: string; readonly identity: ProjectIdentity }> {
    const identity = await projectIdentity(root);
    const file = this.probeFileFor(identity);
    const temporary = `${file}.${process.pid}.part`;
    const entry: ProbeEntry = { version: 1, identity, cachedAt: new Date().toISOString(), probe };
    await mkdir(this.directory, { recursive: true });
    await writeFile(temporary, `${JSON.stringify(entry, null, 2)}\n`, 'utf8');
    await rename(temporary, file);
    return { file, identity };
  }

  /** Read the probe attached to this project, or say that it is missing or older than the window. */
  async readProbe(root: string, maxAgeMs = 5 * 60_000): Promise<ProbeCacheRead> {
    let identity: ProjectIdentity;
    try {
      identity = await projectIdentity(root);
    } catch (error) {
      return { state: 'miss', reason: `the project could not be resolved: ${(error as Error).message}` };
    }
    let raw: string;
    try {
      raw = await readFile(this.probeFileFor(identity), 'utf8');
    } catch {
      return { state: 'miss', reason: 'no live probe has been attached to this project' };
    }
    let entry: ProbeEntry;
    try {
      entry = JSON.parse(raw) as ProbeEntry;
    } catch (error) {
      return { state: 'miss', reason: `the probe cache is not JSON: ${(error as Error).message}` };
    }
    if (entry.version !== 1 || entry.identity.root !== identity.root || entry.identity.git !== identity.git) {
      return { state: 'miss', reason: 'the probe cache belongs to another identity or format' };
    }
    const age = Date.now() - Date.parse(entry.cachedAt);
    if (!Number.isFinite(age) || age > maxAgeMs) {
      return { state: 'stale', reason: `the last probe is older than ${Math.round(maxAgeMs / 1000)} s`, cachedAt: entry.cachedAt };
    }
    return { state: 'hit', probe: entry.probe, cachedAt: entry.cachedAt };
  }

  /**
   * Write the sidecar. This is the only function here that writes inside the project, and it is
   * never called by `write`: a person exporting the report is a different decision from caching it.
   */
  async exportSidecar(root: string, report: WorkspaceReport): Promise<string> {
    const directory = path.join(path.resolve(root), '.kepler');
    const file = path.join(directory, 'workspace.v0.1.json');
    const temporary = `${file}.${process.pid}.part`;
    await mkdir(directory, { recursive: true });
    await writeFile(temporary, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    await rename(temporary, file);
    return file;
  }
}
