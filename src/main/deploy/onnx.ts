/**
 * The policy as a file another machine can load, and the check that it is still the same policy.
 *
 * An export is a second implementation of the network's arithmetic, so it is worth exactly what its
 * parity is worth. Two rules follow, and both are enforced here rather than trusted:
 *
 * - **The graph is checked before it is accepted.** `onnx.checker` runs in the worker, and a model
 *   that does not load is a refusal with the checker's own words rather than a file that looks fine.
 * - **The graph is compared with the checkpoint it came from**, on fixed observations, at a stated
 *   tolerance. A mismatch is the finding: an export that silently transposes a matrix produces
 *   plausible numbers, and nothing downstream would know.
 *
 * The sidecar is not decoration. A graph without its scale cannot be driven — the policy was trained
 * on divided numbers — so `readSidecar` refuses a folder holding an `.onnx` and no declaration of
 * what its inputs mean and how they were scaled.
 */
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** The tolerance this build accepts between a graph and the checkpoint it was exported from. */
export const PARITY_TOLERANCE = 1e-4;

export interface OnnxSidecar {
  readonly kind: 'kepler-onnx';
  readonly version: 1;
  readonly graph: string;
  readonly opset: number;
  readonly inputs: number;
  readonly outputs: number;
  readonly hidden: number;
  /** The number every observation was divided by on the way in and multiplied by on the way out. */
  readonly scale: number;
  readonly checkpointDigest: string;
  readonly checked: boolean;
  readonly observation: readonly string[] | null;
}

export type SidecarReading = { readonly ok: true; readonly sidecar: OnnxSidecar } | { readonly ok: false; readonly sentence: string };

export function parseSidecar(text: string): SidecarReading {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch (error) {
    return { ok: false, sentence: `the sidecar is not JSON: ${error instanceof Error ? error.message : String(error)}` };
  }
  if (parsed === null || typeof parsed !== 'object') return { ok: false, sentence: 'the sidecar is not an object' };
  const record = parsed as Record<string, unknown>;
  if (record['kind'] !== 'kepler-onnx') return { ok: false, sentence: 'the file beside the graph is not a kepler-onnx declaration' };
  if (typeof record['scale'] !== 'number' || !(record['scale'] > 0)) {
    return { ok: false, sentence: 'the sidecar declares no scale, so a driver would have to guess how the observations were divided' };
  }
  if (typeof record['inputs'] !== 'number' || typeof record['outputs'] !== 'number') {
    return { ok: false, sentence: 'the sidecar declares no input and output widths, so a driver cannot know what to feed it' };
  }
  return {
    ok: true,
    sidecar: {
      kind: 'kepler-onnx',
      version: 1,
      graph: typeof record['graph'] === 'string' ? record['graph'] : '',
      opset: typeof record['opset'] === 'number' ? record['opset'] : 0,
      inputs: record['inputs'],
      outputs: record['outputs'],
      hidden: typeof record['hidden'] === 'number' ? record['hidden'] : 0,
      scale: record['scale'],
      checkpointDigest: typeof record['checkpointDigest'] === 'string' ? record['checkpointDigest'] : '',
      checked: record['checked'] === true,
      observation: Array.isArray(record['observation']) ? record['observation'].filter((name): name is string => typeof name === 'string') : null,
    },
  };
}

export async function readSidecar(graphPath: string): Promise<SidecarReading> {
  const text = await readFile(`${graphPath}.json`, 'utf8').catch(() => null);
  if (text === null) {
    return { ok: false, sentence: `${graphPath} has no .json beside it, so nothing says what its inputs mean or how they were scaled` };
  }
  return parseSidecar(text);
}

/** The two scripts this build runs, named once so a caller cannot disagree with a test about them. */
export const EXPORT_SCRIPT = 'sim/export_onnx.py';
export const PARITY_SCRIPT = 'sim/onnx_parity.py';

export interface ExportResult {
  readonly ok: boolean;
  readonly graph: string;
  readonly sidecar: OnnxSidecar | null;
  readonly sentence: string;
}

/**
 * Export one checkpoint, and refuse on anything the exporter or the checker objects to.
 *
 * The interpreter and the repository root are arguments because both are facts about a machine rather
 * than about the code, and a test runs the same function this build runs.
 */
export async function exportPolicy(input: {
  readonly root: string;
  readonly python: string;
  readonly checkpoint: string;
  readonly out: string;
}): Promise<ExportResult> {
  try {
    const { stdout } = await run(input.python, [path.join(input.root, EXPORT_SCRIPT), '--checkpoint', input.checkpoint, '--out', input.out], {
      cwd: input.root,
      timeout: 120_000,
    });
    const last = stdout.trim().split('\n').filter(Boolean).pop() ?? '';
    const parsed = JSON.parse(last) as Record<string, unknown>;
    if (parsed['kind'] === 'refused') {
      return { ok: false, graph: input.out, sidecar: null, sentence: `the exporter refused: ${String(parsed['reason'])}` };
    }
    const reading = await readSidecar(input.out);
    if (!reading.ok) return { ok: false, graph: input.out, sidecar: null, sentence: reading.sentence };
    return {
      ok: true,
      graph: input.out,
      sidecar: reading.sidecar,
      sentence: `exported ${reading.sidecar.inputs} to ${reading.sidecar.outputs} at opset ${reading.sidecar.opset}, checked by onnx.checker`,
    };
  } catch (error) {
    /**
     * A refusal is an exit code and a line of JSON, so it is read out of the error rather than
     * reported as a command that failed: "the exporter refused, because this is not a checkpoint" is
     * the sentence a person can act on.
     */
    const stdout = (error as { stdout?: string }).stdout ?? '';
    const line = stdout.trim().split('\n').filter(Boolean).pop();
    if (line !== undefined && line.startsWith('{')) {
      const parsed = JSON.parse(line) as Record<string, unknown>;
      if (parsed['kind'] === 'refused') {
        return { ok: false, graph: input.out, sidecar: null, sentence: `the exporter refused: ${String(parsed['reason'])}` };
      }
    }
    return { ok: false, graph: input.out, sidecar: null, sentence: `the export could not run: ${error instanceof Error ? error.message : String(error)}` };
  }
}

export interface ParityResult {
  readonly ok: boolean;
  readonly samples: number;
  readonly tolerance: number;
  readonly largest: number;
  readonly sentence: string;
}

/**
 * Compare the graph with its checkpoint on fixed observations.
 *
 * A run that could not happen is a refusal rather than a pass: "the tolerance was met because nothing
 * was compared" is the worst kind of green.
 */
export async function verifyParity(input: {
  readonly root: string;
  readonly python: string;
  readonly checkpoint: string;
  readonly graph: string;
  readonly samples?: number;
  readonly perturb?: boolean;
}): Promise<ParityResult> {
  const samples = input.samples ?? 20;
  const argv = [path.join(input.root, PARITY_SCRIPT), '--checkpoint', input.checkpoint, '--onnx', input.graph, '--samples', String(samples)];
  if (input.perturb === true) argv.push('--perturb');
  try {
    const { stdout } = await run(input.python, argv, { cwd: input.root, timeout: 120_000 });
    const parsed = JSON.parse((stdout.trim().split('\n').filter(Boolean).pop() ?? '{}') as string) as Record<string, unknown>;
    return {
      ok: parsed['ok'] === true,
      samples: typeof parsed['samples'] === 'number' ? parsed['samples'] : 0,
      tolerance: typeof parsed['tolerance'] === 'number' ? parsed['tolerance'] : PARITY_TOLERANCE,
      largest: typeof parsed['largest'] === 'number' ? parsed['largest'] : Number.POSITIVE_INFINITY,
      sentence: typeof parsed['sentence'] === 'string' ? parsed['sentence'] : 'the parity check printed nothing this build understands',
    };
  } catch (error) {
    /**
     * The parity script exits non-zero when the graph disagrees with its checkpoint, which is a
     * finding rather than a crash, so the output is read out of the error before it is called one.
     */
    const stdout = (error as { stdout?: string }).stdout ?? '';
    const line = stdout.trim().split('\n').filter(Boolean).pop();
    if (line !== undefined && line.startsWith('{')) {
      const parsed = JSON.parse(line) as Record<string, unknown>;
      return {
        ok: false,
        samples: typeof parsed['samples'] === 'number' ? parsed['samples'] : 0,
        tolerance: typeof parsed['tolerance'] === 'number' ? parsed['tolerance'] : PARITY_TOLERANCE,
        largest: typeof parsed['largest'] === 'number' ? parsed['largest'] : Number.POSITIVE_INFINITY,
        sentence: typeof parsed['sentence'] === 'string' ? parsed['sentence'] : 'the graph and its checkpoint disagree',
      };
    }
    return {
      ok: false,
      samples: 0,
      tolerance: PARITY_TOLERANCE,
      largest: Number.POSITIVE_INFINITY,
      sentence: `the parity check could not run: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}
