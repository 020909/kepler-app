/**
 * The agent's door to a failed episode, and the one thing it may not do with it.
 *
 * `attributeFailure` reads two step logs and answers with the divergence and the ranked causes. The
 * answer is a typed object rather than a paragraph because the tool's caller is a surface that has to
 * place a marker on a timeline and a row in a table: prose would have to be parsed back into what it
 * already was. The sentences travel beside the numbers for the person who reads them, not instead of.
 *
 * A log that is not there is refused with the artifact named. "No failure to attribute" and "there was
 * no log" are different answers, and a tool that returns an empty ranking for both teaches the model
 * that silence is a result.
 */
import { readFile, stat } from 'node:fs/promises';
import { firstDivergence, type DivergenceResult } from './align.ts';
import { attributionReport, type AblationResult, type AttributionVerdict, type RankedCause } from './counterfactual.ts';
import { readStepLogFrame, snapshotBeforeDivergence } from './restore.ts';
import { tool, ToolRefusal, stringArg, type AgentTool } from '../operation/tools.ts';
import type { RuntimeFrame } from '../../shared/invariants/runtime.ts';

export const ATTRIBUTE_FAILURE = 'kepler:attribution:attribute';
export const ATTRIBUTION_SURFACE = 'the attribution panel';

/** What one attribution answers, in the shapes a surface places rather than reads. */
export interface AttributeFailureResult {
  readonly divergence: DivergenceResult;
  readonly snapshot: { readonly t: number; readonly frame: number; readonly hash: string; readonly sentence: string } | null;
  readonly causes: readonly RankedCause[];
  readonly verdict: AttributionVerdict;
  /** How many ablations the ranking was computed over, so a single-run claim cannot be read into it. */
  readonly ablations: number;
  readonly sentences: readonly string[];
  /** The artifacts this answer could not read, by path. Empty when both logs were there. */
  readonly missing: readonly string[];
}

export interface AttributeFailureRequest {
  /** The failed run's step log. */
  readonly failed: string;
  /** The passing baseline's step log. */
  readonly baseline: string;
  /** A JSON file of ablation rows: `{ "factor": string, "trials": number, "flips": number }`. */
  readonly ablations?: string;
  readonly minimumTrials?: number;
}

/** The frames a divergence check reads: the step log carries the state, not the contacts. */
function runtimeFrames(frames: readonly { readonly t: number; readonly qpos: readonly number[]; readonly qvel: readonly number[] }[]): RuntimeFrame[] {
  return frames.map((frame) => ({ t: frame.t, qpos: frame.qpos, qvel: frame.qvel }));
}

async function fileExists(file: string): Promise<boolean> {
  try {
    return (await stat(file)).isFile();
  } catch {
    return false;
  }
}

async function readAblations(file: string | null): Promise<readonly AblationResult[]> {
  if (file === null) return [];
  const text = await readFile(file, 'utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ToolRefusal(`${file} is not JSON, so it does not list the ablations this attribution ranks. Write one row per ablation: { "factor": string, "trials": number, "flips": number }`);
  }
  const rows = Array.isArray(parsed) ? parsed : (parsed as { ablations?: unknown }).ablations;
  if (!Array.isArray(rows)) {
    throw new ToolRefusal(`${file} has no list of ablations: write an array of { "factor", "trials", "flips" } rows, or drop the argument to report the divergence without a ranking`);
  }
  const ablations: AblationResult[] = [];
  for (const [index, row] of rows.entries()) {
    const entry = row as Partial<AblationResult>;
    if (typeof entry.factor !== 'string' || typeof entry.trials !== 'number' || typeof entry.flips !== 'number') {
      throw new ToolRefusal(`${file} row ${index + 1} is not an ablation: it needs a factor and whole numbers of trials and flips`);
    }
    ablations.push({ factor: entry.factor, trials: entry.trials, flips: entry.flips });
  }
  return ablations;
}

/**
 * Attribute one failed run against a passing baseline.
 *
 * A missing log refuses the whole answer rather than ranking what is left: one arm is not a
 * comparison, and a divergence needs both sides of the same instant.
 */
export async function attributeFailure(request: AttributeFailureRequest): Promise<AttributeFailureResult> {
  const missing: string[] = [];
  for (const file of [request.failed, request.baseline]) {
    if (!(await fileExists(file))) missing.push(file);
  }
  if (missing.length > 0) {
    throw new ToolRefusal(`this attribution needs a step log that is not there: ${missing.join(', ')}. A failure can only be attributed against a run that left a log`);
  }

  const failed = runtimeFrames(await readStepLogFrame(request.failed));
  const baseline = runtimeFrames(await readStepLogFrame(request.baseline));
  const divergence = firstDivergence({ failed, baseline });

  const sentences: string[] = [divergence.sentence];
  let snapshot: AttributeFailureResult['snapshot'] = null;
  if (divergence.t !== null) {
    const pick = snapshotBeforeDivergence(await readStepLogFrame(request.failed), divergence.t);
    if (pick.ok) snapshot = { t: pick.point.t, frame: pick.point.frame, hash: pick.point.hash, sentence: pick.sentence };
    else sentences.push(pick.sentence);
  }

  const ablations = await readAblations(request.ablations ?? null);
  const report = attributionReport(
    divergence,
    ablations,
    request.minimumTrials === undefined ? {} : { minimumTrials: request.minimumTrials },
  );
  if (ablations.length > 0) sentences.push(report.sentence);

  return {
    divergence,
    snapshot,
    causes: report.causes,
    verdict: report.verdict,
    ablations: ablations.length,
    sentences,
    missing: [],
  };
}

/** The tool, declared once: its schema, its channel and the surface the same read is drawn on. */
export function attributionTools(): readonly AgentTool[] {
  return [
    tool({
      name: 'attributeFailure',
      description:
        'Attribute a failed episode to a time, a joint and a ranked set of causes. Reads the failed run\'s step log and a passing baseline\'s step log, and optionally a JSON list of ablations ({factor, trials, flips}). Answers with the divergence, the pre-failure snapshot to restore and the ranked causes, not a narrative.',
      channel: ATTRIBUTE_FAILURE,
      surface: ATTRIBUTION_SURFACE,
      properties: {
        failed: { type: 'string', description: 'path of the failed run\'s step log (JSONL, one frame per line)' },
        baseline: { type: 'string', description: 'path of the passing baseline run\'s step log' },
        ablations: { type: 'string', description: 'optional path of a JSON file of ablation rows: {factor, trials, flips}' },
      },
      required: ['failed', 'baseline'],
      call: async (args) => {
        const ablations = stringArg(args, 'ablations');
        return attributeFailure({
          failed: stringArg(args, 'failed'),
          baseline: stringArg(args, 'baseline'),
          ...(ablations === '' ? {} : { ablations }),
        });
      },
      unexpected: (detail) => `cannot attribute this failure (${detail}). Two step logs are needed: the failed run's and a passing baseline's`,
    }),
  ];
}
