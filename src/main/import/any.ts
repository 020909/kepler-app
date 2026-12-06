import { stat } from 'node:fs/promises';
import path from 'node:path';
import type { KaggleModelTests, ModelTestRecord } from '../model-test/kaggle-eval.ts';

/**
 * K31: any evaluation's results, by what is there: a finished Kepler run folder (run.json and its
 * rows), an Inspect Robots log (.json), rows any eval wrote (kepler_rows.jsonl, or a folder holding
 * it), or an Isaac Lab-Arena experiment.
 */
export async function importAny(
  tests: KaggleModelTests,
  target: string,
  options: { readonly outputRoot?: string | undefined; readonly model?: string; readonly evalName?: string } = {},
): Promise<ModelTestRecord> {
  const info = await stat(target).catch(() => null);
  if (info === null) throw new Error(`${target} does not exist`);
  /** A run Kepler itself finished: its folder is the record, and its sweep is read back from it. */
  if (info.isDirectory() && (await stat(path.join(target, 'run.json')).catch(() => null))?.isFile() === true) return tests.importKeplerRun(target);
  const rowsFile = info.isDirectory() ? path.join(target, 'kepler_rows.jsonl') : target;
  const isArenaFile = /^episode_results(?:_rebuild\d+)?(?:_rank\d+)?\.jsonl$/.test(path.basename(target));
  const hasRows = info.isDirectory() ? (await stat(rowsFile).catch(() => null))?.isFile() === true : target.endsWith('.jsonl') && !isArenaFile;
  if (hasRows) {
    const model = options.model ?? path.basename(info.isDirectory() ? target : path.dirname(target));
    return tests.importRows(rowsFile, { model: model.slice(0, 200), evalName: options.evalName ?? 'rows' }, options.outputRoot);
  }
  if (!info.isDirectory() && target.endsWith('.json')) return tests.importInspect(target, options.outputRoot);
  return tests.importArena(target, options.outputRoot, options.model);
}
