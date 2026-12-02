/**
 * What a remote fit cost: nothing in money, and a measured number in quota hours.
 *
 * Kaggle's free tier is the only backend this beta supports, so the money line is $0 — and a $0 that
 * is written as a sentence rather than omitted is the difference between "free" and "nobody counted".
 * The hours are not free in the same sense: they come out of a 30-hour weekly allowance, they are
 * measured by the service's own clock, and they are the number that decides whether the next fit can
 * run at all.
 *
 * Both travel in the run's record, because a result that does not say what it spent cannot be
 * compared with one that does.
 */
import { writeFile } from 'node:fs/promises';
import path from 'node:path';

/** The record a run writes beside its checkpoint. */
export const COST_RECORD = 'cost.json';

/** The weekly allowance a free Kaggle account has, in GPU hours. Declared, not discovered. */
export const WEEKLY_QUOTA_HOURS = 30;

export interface QuotaSnapshot {
  /** What the service says is left, in hours. Null when nothing could be read. */
  readonly remainingHours: number | null;
  /** When the snapshot was taken, so a stale number is visibly stale. */
  readonly at: string;
}

export interface CostLine {
  /** Dollars, always zero on this build's backend, and named rather than implied. */
  readonly dollars: 0;
  /** GPU-hours this run spent, from its own wall clock when the service did not bill it. */
  readonly gpuHours: number;
  /** Where `gpuHours` came from: the service's own accounting, or this build's clock. */
  readonly measuredBy: 'service' | 'wall-clock';
  readonly quota: QuotaSnapshot | null;
  readonly sentence: string;
}

/**
 * The line itself.
 *
 * `gpuMinutes` is what the run actually took. When the service reports the hours it charged, that
 * figure wins: a person's clock measures how long they waited and the service measures what it
 * spent, and only one of those is on the bill.
 */
export function costLine(input: {
  readonly gpuMinutes: number;
  readonly billedHours?: number | null;
  readonly quota?: QuotaSnapshot | null;
}): CostLine {
  if (!Number.isFinite(input.gpuMinutes) || input.gpuMinutes < 0) {
    throw new Error(`${String(input.gpuMinutes)} is not a number of minutes a run could have spent`);
  }
  const measuredBy = input.billedHours === null || input.billedHours === undefined ? 'wall-clock' : 'service';
  const gpuHours = measuredBy === 'service' ? (input.billedHours as number) : input.gpuMinutes / 60;
  const rounded = Math.round(gpuHours * 1000) / 1000;
  const quota = input.quota ?? null;
  const left = quota === null || quota.remainingHours === null
    ? 'the remaining quota was not read'
    : `${(Math.max(0, quota.remainingHours - rounded)).toFixed(2)} of ${WEEKLY_QUOTA_HOURS} GPU-hours remain this week`;
  return {
    dollars: 0,
    gpuHours: rounded,
    measuredBy,
    quota,
    sentence: `$0.00 \u00b7 ${rounded.toFixed(2)} GPU-hours ${measuredBy === 'service' ? 'billed by the service' : 'measured by this run\u2019s clock'} \u00b7 ${left}`,
  };
}

/** The line written beside a run's checkpoint, so the record and the number cannot drift. */
export async function writeCostLine(folder: string, line: CostLine): Promise<string> {
  const file = path.join(folder, COST_RECORD);
  await writeFile(file, `${JSON.stringify({ version: 1, ...line }, null, 2)}\n`, 'utf8');
  return file;
}
