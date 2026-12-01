import { open, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import {
  WORKSPACE_SCHEMA,
  type WorkspaceCommand,
  type WorkspaceDiagnostic,
  type WorkspaceField,
  type WorkspaceReport,
  type WorkspaceStatus,
  type WorkspaceUnknown,
} from '../../shared/workspace.ts';

/**
 * Discovery stage 1: the static manifests a project declares.
 *
 * This is a bounded, asynchronous walk over one project root. It reads a small set of manifest
 * files, turns the ones that name commands into `WorkspaceCommand` rows, and records every bound it
 * hit: file count, depth, bytes and wall clock. Nothing here executes a project file, writes into
 * the project or follows a symlink. B2 walks and reads; B3 parses the assets; B4 is the separate
 * approved load.
 */

/** What one walk may do before it stops. */
export interface ManifestLimits {
  /** Files examined, manifest or not, before the walk stops. */
  readonly maxFiles?: number;
  /** Directory depth below the root. */
  readonly maxDepth?: number;
  /** Bytes read from any one manifest. */
  readonly maxBytes?: number;
  /** Wall-clock milliseconds before the walk stops. */
  readonly maxMilliseconds?: number;
}

/** What the caller can pass to bound or cancel the walk. */
export interface ManifestRequest {
  /** The project root. */
  readonly root: string;
  /** A cancellation signal; an aborted signal stops before the first read. */
  readonly signal?: AbortSignal;
  /** The bounds for this walk. */
  readonly limits?: ManifestLimits;
}

const DEFAULT_MAX_FILES = 400;
const DEFAULT_MAX_DEPTH = 8;
const DEFAULT_MAX_BYTES = 256 * 1024;
const DEFAULT_MAX_MILLISECONDS = 4_000;

const IGNORED_DIRECTORIES = new Set(['.git', 'node_modules', '.venv', 'venv', '__pycache__', '.cache']);

const MANIFEST_PATTERNS: readonly RegExp[] = [
  /^package\.xml$/,
  /^pyproject\.toml$/,
  /^setup\.py$/,
  /^requirements.*\.txt$/i,
  /^CMakeLists\.txt$/,
  /^Dockerfile(?:\..+)?$/,
  /^Makefile$/,
  /\.launch(?:\.xml)?$/i,
  /\.ya?ml$/i,
];

function isManifest(name: string): boolean {
  return MANIFEST_PATTERNS.some((pattern) => pattern.test(name));
}

function lineAt(text: string, index: number): number {
  return text.slice(0, index).split('\n').length;
}

function foundField<T>(value: T, file: string, line: number, reason: string): WorkspaceField<T> {
  return { value, status: 'found', evidence: [{ file, line }], reason };
}

function inferredField<T>(value: T, file: string, line: number, reason: string): WorkspaceField<T> {
  return { value, status: 'inferred', evidence: [{ file, line }], reason };
}

function command(input: {
  readonly id: string;
  readonly root: string;
  readonly file: string;
  readonly line: number;
  readonly argv: readonly string[];
  readonly reason: string;
}): WorkspaceCommand {
  return {
    id: input.id,
    status: 'inferred',
    evidence: [{ file: input.file, line: input.line }],
    reason: input.reason,
    argv: inferredField(input.argv, input.file, input.line, input.reason),
    cwd: foundField(input.root, input.file, 1, 'the command runs at the project root'),
  };
}

function manifestCommand(relative: string, name: string, text: string, root: string): readonly WorkspaceCommand[] {
  const commands: WorkspaceCommand[] = [];
  if (name === 'Makefile') {
    for (const match of text.matchAll(/^([A-Za-z0-9_][A-Za-z0-9_.-]*):(?![:=])/gm)) {
      const target = match[1];
      if (target === undefined) continue;
      const line = lineAt(text, match.index ?? 0);
      commands.push(
        command({
          id: `command:${relative}#make:${target}`,
          root,
          file: relative,
          line,
          argv: ['make', target],
          reason: `the Makefile declares the ${target} target`,
        }),
      );
    }
  }
  if (name === 'CMakeLists.txt') {
    for (const match of text.matchAll(/add_executable\s*\(\s*([A-Za-z0-9_.-]+)/g)) {
      const target = match[1];
      if (target === undefined) continue;
      const line = lineAt(text, match.index ?? 0);
      commands.push(
        command({
          id: `command:${relative}#cmake:${target}`,
          root,
          file: relative,
          line,
          argv: ['cmake', '--build', '.', '--target', target],
          reason: `CMakeLists.txt declares the ${target} executable`,
        }),
      );
    }
  }
  if (/\.launch(?:\.xml)?$/i.test(name)) {
    commands.push(
      command({
        id: `command:${relative}#ros2-launch`,
        root,
        file: relative,
        line: 1,
        argv: ['ros2', 'launch', relative],
        reason: 'the launch file is the command the project starts it with',
      }),
    );
  }
  return commands;
}

function unknown(input: {
  readonly id: string;
  readonly path: string;
  readonly file: string;
  readonly needed: WorkspaceUnknown['needed'];
  readonly reason: string;
}): WorkspaceUnknown {
  return {
    id: input.id,
    status: 'unknown',
    evidence: [{ file: input.file, line: 1 }],
    reason: input.reason,
    path: input.path,
    needed: input.needed,
  };
}

function diagnostic(input: {
  readonly id: string;
  readonly code: string;
  readonly severity: WorkspaceDiagnostic['severity'];
  readonly message: string;
  readonly file: string;
}): WorkspaceDiagnostic {
  return {
    id: input.id,
    status: 'found',
    evidence: [{ file: input.file, line: 1 }],
    reason: input.message,
    code: input.code,
    severity: input.severity,
    message: input.message,
  };
}

async function readHead(file: string, maxBytes: number): Promise<{ readonly text: string; readonly bytes: number; readonly truncated: boolean }> {
  const info = await stat(file);
  const bytes = Math.min(info.size, maxBytes);
  const handle = await open(file, 'r');
  try {
    const buffer = Buffer.alloc(bytes);
    const read = await handle.read(buffer, 0, bytes, 0);
    return {
      text: buffer.subarray(0, read.bytesRead).toString('utf8'),
      bytes: read.bytesRead,
      truncated: info.size > maxBytes,
    };
  } finally {
    await handle.close();
  }
}

function emptyReport(root: string, generatedAt: string): WorkspaceReport {
  return {
    schema: WORKSPACE_SCHEMA,
    root,
    generatedAt,
    robots: [],
    sensors: [],
    datasets: [],
    worlds: [],
    simulators: [],
    policies: [],
    commands: [],
    compute: [],
    unknowns: [],
    diagnostics: [],
    bounds: { filesScanned: 0, filesSkipped: 0, bytesRead: 0, seconds: 0, skipped: [], cancelled: false },
  };
}

/** Walk one project for its stage-1 manifests and return the partial workspace report. */
export async function discoverManifests(request: ManifestRequest): Promise<WorkspaceReport> {
  const started = performance.now();
  const root = path.resolve(request.root);
  const maxFiles = request.limits?.maxFiles ?? DEFAULT_MAX_FILES;
  const maxDepth = request.limits?.maxDepth ?? DEFAULT_MAX_DEPTH;
  const maxBytes = request.limits?.maxBytes ?? DEFAULT_MAX_BYTES;
  const maxMilliseconds = request.limits?.maxMilliseconds ?? DEFAULT_MAX_MILLISECONDS;
  const generatedAt = new Date().toISOString();
  const commands: WorkspaceCommand[] = [];
  const unknowns: WorkspaceUnknown[] = [];
  const diagnostics: WorkspaceDiagnostic[] = [];
  const skipped: string[] = [];
  const seenCommands = new Set<string>();
  const queue: { readonly directory: string; readonly depth: number }[] = [{ directory: root, depth: 0 }];
  let files = 0;
  let bytes = 0;
  let filesSkipped = 0;
  let stop: string | null = null;

  const stopFor = (reason: string): void => {
    if (stop === null) stop = reason;
  };

  while (queue.length > 0) {
    if (request.signal?.aborted === true) {
      stopFor('the scan was cancelled before it finished');
      break;
    }
    if (performance.now() - started > maxMilliseconds) {
      stopFor(`stopped after ${maxMilliseconds} ms, so this report covers what was read by then`);
      break;
    }
    const next = queue.shift();
    if (next === undefined) break;
    let entries;
    try {
      entries = await readdir(next.directory, { withFileTypes: true });
    } catch (error) {
      const file = path.relative(root, next.directory) || '.';
      diagnostics.push(
        diagnostic({
          id: `diagnostic:${file}#unreadable`,
          code: 'MANIFEST_UNREADABLE',
          severity: 'warning',
          message: `could not list ${file}: ${(error as Error).message}`,
          file,
        }),
      );
      continue;
    }
    for (const entry of entries) {
      if (stop !== null) break;
      if (entry.name.startsWith('.') || IGNORED_DIRECTORIES.has(entry.name)) continue;
      const full = path.join(next.directory, entry.name);
      if (entry.isDirectory()) {
        if (next.depth >= maxDepth) {
          if (!skipped.includes(`stopped below depth ${maxDepth}`)) skipped.push(`stopped below depth ${maxDepth}`);
          continue;
        }
        queue.push({ directory: full, depth: next.depth + 1 });
        continue;
      }
      if (!entry.isFile()) continue;
      if (files >= maxFiles) {
        stopFor(`stopped after ${maxFiles} files, so this report covers what was read by then`);
        break;
      }
      files += 1;
      if (!isManifest(entry.name)) continue;
      const relative = path.relative(root, full);
      let reading;
      try {
        reading = await readHead(full, maxBytes);
      } catch (error) {
        diagnostics.push(
          diagnostic({
            id: `diagnostic:${relative}#unreadable`,
            code: 'MANIFEST_UNREADABLE',
            severity: 'warning',
            message: `could not read ${relative}: ${(error as Error).message}`,
            file: relative,
          }),
        );
        continue;
      }
      bytes += reading.bytes;
      if (reading.truncated) {
        filesSkipped += 1;
        const reason = `read the first ${maxBytes} bytes of ${relative}`;
        if (!skipped.includes(reason)) skipped.push(reason);
        unknowns.push(
          unknown({
            id: `unknown:${relative}#truncated`,
            path: relative,
            file: relative,
            needed: 'user',
            reason,
          }),
        );
      }
      for (const found of manifestCommand(relative, entry.name, reading.text, root)) {
        const signature = `${found.id}:${found.argv.value?.join(' ')}`;
        if (seenCommands.has(signature)) continue;
        seenCommands.add(signature);
        commands.push(found);
      }
    }
  }

  if (stop !== null) skipped.push(stop);
  const cancelled = request.signal?.aborted === true || files >= maxFiles || (stop !== null && String(stop).includes(' ms'));
  return {
    ...emptyReport(root, generatedAt),
    commands,
    unknowns,
    diagnostics,
    bounds: {
      filesScanned: files,
      filesSkipped,
      bytesRead: bytes,
      seconds: Math.round((performance.now() - started) / 10) / 100,
      skipped,
      cancelled,
    },
  };
}

export type { WorkspaceStatus };
