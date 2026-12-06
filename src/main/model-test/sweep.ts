import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { compareModelTests, readModelTestFolder, scoreRun } from './score.ts';

/** One tested checkpoint of a fine-tune sweep, in the shape Watch a run's chart draws. */
export interface SweepRow {
  readonly step: string;
  readonly against: string | null;
  readonly verdict: 'baseline' | 'better' | 'same' | 'regression' | 'failed';
  readonly line: string;
  readonly sentence: string;
  readonly testId: string;
  readonly rate: number;
  readonly low: number;
  readonly high: number;
  readonly loss?: number;
}

export interface SweepView {
  readonly rows: readonly SweepRow[];
  readonly lossCurve: { readonly tag: string; readonly points: readonly { readonly step: number; readonly value: number }[] } | null;
  readonly diverged: string | null;
  readonly training: { readonly line: string; readonly sentence: string } | null;
}

/** The label's step: the base is step 0, s<N> is step N, the last checkpoint is the run's last step. */
export function stepOf(label: string, lastStep: number): number | null {
  if (label === 'a') return 0;
  if (label === 'b') return lastStep;
  const match = /^s(\d+)$/.exec(label);
  return match === null ? null : Number(match[1]);
}

/**
 * Launch, moment 3, for real: a fine-tune that tested every N-step checkpoint on the same starts as
 * the base becomes loss and task success per checkpoint. Each checkpoint is compared with the one
 * before it on those starts; where loss fell and success fell is named. Null when the run is not a
 * sweep (fewer than three tested models).
 */
export async function sweepView(folder: string): Promise<SweepView | null> {
  const run = await readModelTestFolder(folder);
  const receipt = JSON.parse(await readFile(path.join(folder, 'run.json'), 'utf8').catch(() => '{}')) as {
    training?: { steps?: number; curve?: { step: number; loss: number }[] };
  };
  const lastStep = receipt.training?.steps ?? 0;
  const labels = run.receipt.config.models
    .map((model) => ({ label: model.label, step: stepOf(model.label, lastStep) }))
    .filter((entry): entry is { label: string; step: number } => entry.step !== null && run.rows.some((row) => row.label === entry.label))
    .sort((a, b) => a.step - b.step);
  if (labels.length < 3) return null;
  const curve = (receipt.training?.curve ?? []).filter((point) => Number.isFinite(point.step) && Number.isFinite(point.loss));
  const lossAt = (step: number): number | undefined => {
    let found: number | undefined;
    for (const point of curve) {
      if (point.step > step) break;
      found = point.loss;
    }
    return found;
  };
  const rows: SweepRow[] = [];
  let diverged: string | null = null;
  for (let i = 0; i < labels.length; i += 1) {
    const { label, step } = labels[i]!;
    const score = await scoreRun(folder, label);
    const loss = step === 0 ? undefined : lossAt(step);
    const base = { step: String(step), testId: `${path.basename(folder)}:${label}`, rate: score.rate, low: score.low, high: score.high, ...(loss === undefined ? {} : { loss }) };
    if (i === 0) {
      rows.push({ ...base, against: null, verdict: 'baseline', line: `Base · ${score.line}`, sentence: score.sentence });
      continue;
    }
    const previous = labels[i - 1]!;
    const compared = await compareModelTests({ folder, label: previous.label }, { folder, label });
    if (!compared.ok) {
      rows.push({ ...base, against: String(previous.step), verdict: 'failed', line: 'Could not compare', sentence: compared.sentence });
      continue;
    }
    const points = `${compared.deltaPoints >= 0 ? '+' : ''}${compared.deltaPoints.toFixed(0)} points`;
    const verdict = compared.highPoints < 0 ? 'regression' : compared.lowPoints > 0 ? 'better' : 'same';
    const word = verdict === 'regression' ? 'Regression' : verdict === 'better' ? 'Better' : 'No clear change';
    rows.push({ ...base, against: String(previous.step), verdict, line: `${word} · ${points} vs step ${previous.step}${loss === undefined ? '' : ` · loss ${loss.toFixed(3)}`}`, sentence: compared.sentence });
    const before = previous.step === 0 ? undefined : lossAt(previous.step);
    if (diverged === null && verdict === 'regression' && loss !== undefined && (before === undefined || loss < before)) diverged = String(step);
  }
  const best = rows.reduce((a, b) => (b.rate > a.rate ? b : a));
  return {
    rows,
    lossCurve: curve.length === 0 ? null : { tag: 'train loss', points: curve.map((point) => ({ step: point.step, value: point.loss })) },
    diverged,
    training: {
      line: diverged !== null ? `Loss fell, success fell · step ${diverged}` : `Best on the task: step ${best.step}`,
      sentence: `Each checkpoint was tested on the same ${String(run.receipt.config.episodesPerTask)} starts as the base and compared with the one before it.`,
    },
  };
}
