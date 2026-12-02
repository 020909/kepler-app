/**
 * The normalisation a checkpoint carries, read beside it and checked against the data it fitted.
 *
 * A policy is trained on divided numbers, so it can only be driven by somebody who divides its
 * observations the same way. The scale was the first half of that and the per-channel statistics are
 * the second: a mean and a spread per joint, written by the fit that measured them, in a file beside
 * the checkpoint and in the checkpoint itself.
 *
 * **Checked, not trusted.** A reader that accepted the file would accept a file copied from another
 * dataset, and the failure of that would be a policy that loads, runs, and aims a centimetre off.
 * So the verifier recomputes the statistics from the rows and refuses on any channel whose mean or
 * spread differs: `sim/train.py` writes the file and `src/main/data/datasets.ts` computes the same
 * numbers on this side, and two implementations that agree are evidence rather than decoration.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { featureStats, type FeatureStats } from '../data/datasets.ts';

export const NORM_STATS_FILE = 'norm_stats.json';

export interface NormStats {
  readonly kind: 'kepler-norm-stats';
  readonly version: 1;
  readonly observation: readonly FeatureStats[];
  readonly action: readonly FeatureStats[];
  readonly observationNames: readonly string[];
  readonly source: unknown;
  readonly codeRevision: string | null;
}

export type NormReading = { readonly ok: true; readonly stats: NormStats } | { readonly ok: false; readonly reason: string };

const isStat = (value: unknown): value is FeatureStats => {
  if (value === null || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return ['mean', 'std', 'min', 'max', 'q01', 'q99'].every((key) => typeof record[key] === 'number' && Number.isFinite(record[key] as number));
};

/**
 * The file, read strictly.
 *
 * A file with no observation statistics is refused rather than defaulted to zero, because a default
 * of zero is a normalisation that does nothing and reports itself as present.
 */
export function parseNormStats(text: string): NormReading {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch (error) {
    return { ok: false, reason: `${NORM_STATS_FILE} is not JSON: ${error instanceof Error ? error.message : String(error)}` };
  }
  if (parsed === null || typeof parsed !== 'object') return { ok: false, reason: `${NORM_STATS_FILE} is not an object` };
  const record = parsed as Record<string, unknown>;
  if (record['kind'] !== 'kepler-norm-stats') return { ok: false, reason: `${NORM_STATS_FILE} is not a kepler-norm-stats record` };
  if (record['version'] !== 1) return { ok: false, reason: `${NORM_STATS_FILE} is version ${String(record['version'])} and this build reads version 1` };
  const observation = record['observation'];
  const action = record['action'];
  if (!Array.isArray(observation) || observation.length === 0 || !observation.every(isStat)) {
    return { ok: false, reason: `${NORM_STATS_FILE} carries no per-channel observation statistics` };
  }
  if (!Array.isArray(action) || action.length === 0 || !action.every(isStat)) {
    return { ok: false, reason: `${NORM_STATS_FILE} carries no per-channel action statistics` };
  }
  const names = Array.isArray(record['observationNames']) ? record['observationNames'].filter((name): name is string => typeof name === 'string') : [];
  return {
    ok: true,
    stats: {
      kind: 'kepler-norm-stats',
      version: 1,
      observation: observation as FeatureStats[],
      action: action as FeatureStats[],
      observationNames: names,
      source: record['source'] ?? null,
      codeRevision: typeof record['codeRevision'] === 'string' ? record['codeRevision'] : null,
    },
  };
}

/** The statistics beside a checkpoint, by the checkpoint's own path. */
export async function readNormStatsBeside(checkpointFile: string): Promise<NormReading> {
  const file = path.join(path.dirname(checkpointFile), NORM_STATS_FILE);
  const text = await readFile(file, 'utf8').catch(() => null);
  if (text === null) return { ok: false, reason: `${checkpointFile} has no ${NORM_STATS_FILE} beside it, so a consumer would have to guess how the numbers were divided` };
  return parseNormStats(text);
}

export interface NormFinding {
  readonly channel: 'observation' | 'action';
  readonly index: number;
  readonly field: 'mean' | 'std';
  readonly declared: number;
  readonly computed: number;
  readonly sentence: string;
}

/**
 * The statistics against the rows they claim to describe.
 *
 * The tolerance is relative to the values' own magnitude, because a joint measured in radians and a
 * pixel coordinate in an arena are ten orders of magnitude apart and one absolute tolerance cannot
 * be right for both. It is tight enough to catch a file from another dataset (which differs by a
 * factor, not a rounding) and loose enough for a float written by another language.
 */
export function verifyNormStats(
  declared: NormStats,
  rows: { readonly states: readonly (readonly number[])[]; readonly actions: readonly (readonly number[])[] },
  tolerance = 1e-9,
): readonly NormFinding[] {
  const findings: NormFinding[] = [];
  const compare = (channel: 'observation' | 'action', wanted: readonly FeatureStats[], values: readonly (readonly number[])[]): void => {
    const width = wanted.length;
    for (let index = 0; index < width; index += 1) {
      const column = values.map((row) => Number(row[index] ?? 0));
      const computed = featureStats(column);
      const claim = wanted[index]!;
      for (const field of ['mean', 'std'] as const) {
        const scale = Math.max(1e-9, Math.abs(computed[field]), Math.abs(claim[field]));
        if (Math.abs(computed[field] - claim[field]) > tolerance * scale) {
          findings.push({
            channel,
            index,
            field,
            declared: claim[field],
            computed: computed[field],
            sentence: `${channel} channel ${index} declares ${field} ${claim[field]} and the data gives ${computed[field]}, so this normalisation was measured on another dataset`,
          });
        }
      }
    }
  };
  compare('observation', declared.observation, rows.states);
  compare('action', declared.action, rows.actions);
  return findings;
}

/** The sentence a surface shows, which is a claim about whether a checkpoint can be driven. */
export function normSentence(stats: NormStats, findings: readonly NormFinding[]): string {
  const channels = `${stats.observation.length} observation and ${stats.action.length} action channels`;
  if (findings.length === 0) return `normalisation verified against the data it was measured on: ${channels}`;
  const first = findings[0]!;
  const rest = findings.length - 1;
  return `normalisation does not match its data: ${first.sentence}${rest > 0 ? ` (and ${rest} more)` : ''}`;
}
