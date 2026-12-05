import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { rowsFrom } from '../watch/command-eval.ts';

/**
 * K31: rows from any evaluation, one JSON object per line (`task`, `episode`, `seed`, `success`,
 * optionally `reward`): the format a team's own eval writes as kepler_rows.jsonl, whatever its
 * framework or simulator. Written as a Kepler result folder under the eval's name, so two runs of
 * the same eval compare episode by episode.
 */
export async function writeRowsFolder(
  file: string,
  into: string,
  runId: string,
  names: { readonly model: string; readonly evalName: string },
): Promise<{ folder: string; episodes: number; successes: number; tasks: number }> {
  if (!/^[\w.:-]{1,64}$/.test(names.evalName)) throw new Error('Name the eval with letters, digits, dots, colons or dashes');
  const rows = rowsFrom(await readFile(file, 'utf8'));
  const folder = path.join(into, runId);
  await mkdir(path.join(folder, 'runs', 'a', 'round-0'), { recursive: true });
  const successes = rows.filter((row) => row.success).length;
  const tasks = new Set(rows.map((row) => row.task_group)).size;
  await writeFile(
    path.join(folder, 'run.json'),
    `${JSON.stringify(
      {
        run: runId,
        status: 'done',
        config: {
          pin: 'command',
          seed: 0,
          episodesPerTask: Math.max(...[...new Set(rows.map((row) => row.task_group))].map((task) => rows.filter((row) => row.task_group === task).length)),
          benchmark: { id: `custom:${names.evalName}` },
          models: [{ label: 'a', id: names.model, revision: `rows:${path.basename(path.dirname(file))}`, name: names.model }],
        },
        stop: null,
        source: { kind: 'rows', file },
      },
      null,
      2,
    )}\n`,
  );
  await writeFile(path.join(folder, 'kepler_episodes.json'), `${JSON.stringify({ version: 1, run: runId, rows }, null, 2)}\n`);
  await writeFile(path.join(folder, 'runs', 'a', 'round-0', 'eval_info.json'), `${JSON.stringify({ overall: { n_success: successes, n_episodes: rows.length }, source: 'rows' }, null, 2)}\n`);
  return { folder, episodes: rows.length, successes, tasks };
}
