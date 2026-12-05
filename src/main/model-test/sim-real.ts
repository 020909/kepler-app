import type { ModelTestRecord } from './kaggle-eval.ts';
import { scoreRun, simRealAgreement } from './score.ts';

/**
 * K31: how far a team can trust its simulator for choosing what ships, from the runs it already
 * has. A checkpoint counts when it has a finished real-robot run and a finished simulation run under
 * the same model name; the latest of each is used. Null until two checkpoints qualify.
 */
export async function agreementFromRuns(runs: readonly ModelTestRecord[]): Promise<{ readonly line: string; readonly sentence: string; readonly checkpoints: number } | null> {
  const finished = runs.filter((run) => run.state === 'done' && run.folder !== null && run.compareWith === null);
  const latest = (kind: 'real' | 'sim'): Map<string, ModelTestRecord> => {
    const found = new Map<string, ModelTestRecord>();
    for (const run of finished) {
      const real = run.request.benchmark.startsWith('real:');
      if ((kind === 'real') !== real) continue;
      const seen = found.get(run.request.modelId);
      if (seen === undefined || (run.finishedAt ?? run.startedAt) > (seen.finishedAt ?? seen.startedAt)) found.set(run.request.modelId, run);
    }
    return found;
  };
  const real = latest('real');
  const sim = latest('sim');
  const names = [...real.keys()].filter((name) => sim.has(name));
  if (names.length < 2) return null;
  const entries = [];
  for (const name of names) {
    const [simScore, realScore] = await Promise.all([scoreRun(sim.get(name)!.folder!), scoreRun(real.get(name)!.folder!)]);
    entries.push({ name, sim: simScore.rate, real: realScore.rate });
  }
  const answer = simRealAgreement(entries);
  return { line: answer.line, sentence: answer.sentence, checkpoints: entries.length };
}
