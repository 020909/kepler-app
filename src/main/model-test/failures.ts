import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { FAILURE_MODE, type FailureCount } from '../../shared/failures.ts';

/**
 * K31: failure modes recorded beside a run's rows, in `kepler_failures.json`, one entry per failed
 * start the operator explained. A run without the file has no modes, which is not the same as none.
 */
export interface FailureEntry {
  readonly task: string;
  readonly seed: number;
  readonly mode: string;
}

const FILE = 'kepler_failures.json';

export async function writeFailures(folder: string, entries: readonly FailureEntry[]): Promise<void> {
  for (const entry of entries) {
    if (!FAILURE_MODE.test(entry.mode)) throw new Error(`"${entry.mode}" is not a failure mode Kepler will record: keep it to 40 letters, digits or spaces`);
  }
  await writeFile(path.join(folder, FILE), `${JSON.stringify({ version: 1, failures: entries }, null, 2)}\n`);
}

/** Counts per mode, most frequent first; null when the run recorded no modes. */
export async function failureCounts(folder: string): Promise<FailureCount[] | null> {
  const text = await readFile(path.join(folder, FILE), 'utf8').catch(() => null);
  if (text === null) return null;
  const parsed = JSON.parse(text) as { version?: number; failures?: FailureEntry[] };
  if (parsed.version !== 1 || !Array.isArray(parsed.failures)) return null;
  const counts = new Map<string, number>();
  for (const entry of parsed.failures) {
    if (typeof entry.mode === 'string' && FAILURE_MODE.test(entry.mode)) counts.set(entry.mode, (counts.get(entry.mode) ?? 0) + 1);
  }
  return [...counts.entries()].map(([mode, count]) => ({ mode, count })).sort((a, b) => b.count - a.count || a.mode.localeCompare(b.mode));
}
