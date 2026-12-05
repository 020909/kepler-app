/**
 * Kepler's built-in example results (K31, DX-D3): real model tests, run on Kaggle and shipped
 * with the app, so a first look at Evaluate shows a real result rather than an empty page.
 *
 * Each lives in `examples/model-tests/<name>/` beside `sim/` (packaged into the bundle by
 * scripts/package.mjs) with the run's own files and a `record.json`. The record's id always starts
 * with `example-`, which is how the page labels it and keeps it from being signed again.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { ModelTestRecord } from './kaggle-eval.ts';

export const EXAMPLE_PREFIX = 'example-';

export function isExample(id: string): boolean {
  return id.startsWith(EXAMPLE_PREFIX);
}

export async function readExamples(root: string): Promise<ModelTestRecord[]> {
  const base = path.join(root, 'examples', 'model-tests');
  const names = await readdir(base).catch(() => [] as string[]);
  const found: ModelTestRecord[] = [];
  for (const name of names.sort()) {
    const text = await readFile(path.join(base, name, 'record.json'), 'utf8').catch(() => null);
    if (text === null) continue;
    try {
      const record = JSON.parse(text) as ModelTestRecord;
      found.push({ ...record, id: `${EXAMPLE_PREFIX}${name}`, folder: path.join(base, name), kaggle: null });
    } catch {
      /* an unreadable example is skipped; the page simply shows one fewer */
    }
  }
  return found;
}
