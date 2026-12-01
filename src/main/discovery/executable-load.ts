import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import path from 'node:path';
import type { Provenance } from '../../shared/embodiment/types.ts';

/**
 * The approved executable-load path.
 *
 * Discovery is static. This is the separate operation B4 exists for: a person approves one file, a
 * worker subprocess loads it with MuJoCo or expands it with Xacro, and the answer is tagged
 * `executable-load`. The only entry point requires an approval record, and the path must stay inside
 * the project root. The caller enforces the timeout and kills the worker; the worker also sets its
 * own alarm, so a hung import cannot outlive the request.
 */

export const EXECUTABLE_LOAD_PROTOCOL = 1;
export const DEFAULT_LOAD_TIMEOUT_MS = 15_000;

export type ExecutableLoadFormat = 'mjcf' | 'xacro';

export type ExecutableLoadCode =
  | 'NOT_APPROVED'
  | 'PATH_OUTSIDE_ROOT'
  | 'WORKER_MISSING'
  | 'WORKER_EXIT'
  | 'LOAD_TIMEOUT'
  | 'CANCELLED'
  | 'BAD_RESPONSE'
  | 'BAD_REQUEST'
  | 'UNKNOWN_OP'
  | 'MJCF_MISSING'
  | 'MJCF_PARSE_ERROR'
  | 'XACRO_FAILED'
  | 'DEPENDENCY_MISSING';

/** A person's decision to let this one file execute. */
export interface ExecutableLoadApproval {
  /** Who approved it. An empty name is not an approval. */
  readonly approvedBy: string;
  /** When the approval was taken, ISO form. */
  readonly approvedAt: string;
  /** What the person was told they were approving. */
  readonly reason: string;
}

export interface ExecutableLoadRequest {
  /** The project root the file must stay inside. */
  readonly root: string;
  /** The project-relative file. */
  readonly path: string;
  /** Which loader the approval covers. */
  readonly format: ExecutableLoadFormat;
  /** The approval record. Required at runtime as well as in the type. */
  readonly approval: ExecutableLoadApproval;
  /** Timeout in milliseconds. */
  readonly timeoutMs?: number;
  /** The Python executable; defaults to python3. */
  readonly python?: string;
  /** The checkout holding `sim/load.py`; defaults to the current directory. */
  readonly simRoot?: string;
  /** Cancellation; the worker is killed and the result says so. */
  readonly signal?: AbortSignal;
}

export type ExecutableLoadResult =
  | {
      readonly ok: true;
      readonly kind: 'executable-load';
      readonly format: ExecutableLoadFormat;
      /** The project-relative file that was loaded. */
      readonly path: string;
      /** The provenance every value from this path carries. */
      readonly provenance: Extract<Provenance, { source: 'executable-load' }>;
      /** The worker's own answer, version and id included. */
      readonly details: Readonly<Record<string, unknown>>;
    }
  | {
      readonly ok: false;
      readonly error: { readonly code: ExecutableLoadCode; readonly message: string };
    };

function refuse(code: ExecutableLoadCode, message: string): ExecutableLoadResult {
  return { ok: false, error: { code, message } };
}

function inside(root: string, file: string): { readonly target: string; readonly relative: string } | null {
  const target = path.resolve(root, file);
  const relative = path.relative(root, target);
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) return null;
  return { target, relative };
}

/** Run one approved load. No other function in discovery may call a worker. */
export function runExecutableLoad(request: ExecutableLoadRequest): Promise<ExecutableLoadResult> {
  if (request.approval.approvedBy.trim() === '' || request.approval.approvedAt.trim() === '') {
    return Promise.resolve(refuse('NOT_APPROVED', 'no person approved this load, so no file was executed'));
  }
  const insideRoot = inside(path.resolve(request.root), request.path);
  if (insideRoot === null) {
    return Promise.resolve(refuse('PATH_OUTSIDE_ROOT', `${request.path} is outside the project root, so it was not loaded`));
  }
  const timeoutMs = request.timeoutMs ?? DEFAULT_LOAD_TIMEOUT_MS;
  const python = request.python ?? 'python3';
  const worker = path.join(path.resolve(request.simRoot ?? process.cwd()), 'sim', 'load.py');
  if (request.signal?.aborted === true) return Promise.resolve(refuse('CANCELLED', 'the load was cancelled before it started'));

  return new Promise<ExecutableLoadResult>((resolve) => {
    const child = spawn(python, [worker], {
      cwd: path.resolve(request.root),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let settled = false;
    let stderr = '';
    let timer: NodeJS.Timeout | null = null;
    const finish = (result: ExecutableLoadResult): void => {
      if (settled) return;
      settled = true;
      if (timer !== null) clearTimeout(timer);
      resolve(result);
      child.kill('SIGKILL');
    };
    child.stderr.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-2_000);
    });
    child.on('error', (error) => {
      finish(refuse('WORKER_MISSING', `the load worker could not start: ${error.message}`));
    });
    child.on('exit', (code) => {
      finish(refuse('WORKER_EXIT', `the load worker exited with ${String(code)}${stderr === '' ? '' : `: ${stderr.trim()}`}`));
    });
    const lines = createInterface({ input: child.stdout });
    lines.on('line', (line) => {
      if (line.trim() === '') return;
      let answer: Record<string, unknown>;
      try {
        answer = JSON.parse(line) as Record<string, unknown>;
      } catch {
        finish(refuse('BAD_RESPONSE', 'the load worker answered with something that is not JSON'));
        return;
      }
      if (answer['version'] !== EXECUTABLE_LOAD_PROTOCOL || answer['id'] !== 1) {
        finish(refuse('BAD_RESPONSE', 'the load worker answered a different protocol version or request'));
        return;
      }
      if (answer['kind'] === 'refused') {
        const code = String(answer['code'] ?? 'BAD_RESPONSE');
        const known = code as ExecutableLoadCode;
        finish(refuse(known, String(answer['reason'] ?? 'the load worker refused without a sentence')));
        return;
      }
      if (answer['kind'] !== 'loaded' && answer['kind'] !== 'expanded') {
        finish(refuse('BAD_RESPONSE', `the load worker answered ${String(answer['kind'])}`));
        return;
      }
      finish({
        ok: true,
        kind: 'executable-load',
        format: request.format,
        path: insideRoot.relative,
        provenance: {
          source: 'executable-load',
          file: insideRoot.relative,
          line: null,
          note: `${request.format} loaded after approval by ${request.approval.approvedBy} at ${request.approval.approvedAt}: ${request.approval.reason}`,
        },
        details: answer,
      });
    });
    timer = setTimeout(() => {
      finish(refuse('LOAD_TIMEOUT', `the load did not finish within ${timeoutMs} ms`));
    }, timeoutMs);
    if (request.signal !== undefined) {
      request.signal.addEventListener('abort', () => finish(refuse('CANCELLED', 'the load was cancelled')), { once: true });
    }
    child.stdin.write(
      `${JSON.stringify({
        version: EXECUTABLE_LOAD_PROTOCOL,
        id: 1,
        op: request.format === 'mjcf' ? 'load-mjcf' : 'expand-xacro',
        path: insideRoot.target,
        timeout_ms: timeoutMs,
      })}\n`,
    );
  });
}
