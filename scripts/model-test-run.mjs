/**
 * Run a Kepler model test from the command line, through the same service the app uses.
 *
 *   node --experimental-strip-types scripts/model-test-run.mjs --check  <model> <benchmark> [--compare <model>]
 *   node --experimental-strip-types scripts/model-test-run.mjs --go     <model> <benchmark> <episodes> [--compare <model>]
 *   ... --go <model> <benchmark> <episodes> --finetune <hub dataset> [steps] [--every N]   fine-tune on a T4, then test it (and each N-step checkpoint) against the base
 *
 * It writes to the app's own store (`~/Library/Application Support/kepler/model-tests.json`) and
 * attempt book, so the run shows on Evaluate and its GPU time counts in the same week. It prints
 * the GPU estimate before anything is pushed, then follows the job and prints the score.
 */
import { homedir } from 'node:os';
import path from 'node:path';
import { AttemptBook } from '../src/main/attempts/index.ts';
import { createHubClient, inspectModel } from '../src/main/hub/client.ts';
import { readHubToken } from '../src/main/hub/index.ts';
import { parseRequest, parseTrain } from '../src/main/ipc/model-test.ts';
import { KaggleModelTests } from '../src/main/model-test/kaggle-eval.ts';
import { readKernelSources } from '../src/main/model-test/kernel.ts';
import { compareModelTests, scoreRun } from '../src/main/model-test/score.ts';
import { KaggleDriver, readKaggleCredential } from '../src/main/remote/kaggle.ts';
import { FINAL_STATES } from '../src/shared/model-test.ts';

const USER_DATA = path.join(homedir(), 'Library', 'Application Support', 'kepler');
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const [mode, model, benchmark, third, ...rest] = process.argv.slice(2);
const all = [third, ...rest];
const compareAt = all.indexOf('--compare');
const compareWith = compareAt >= 0 ? (all[compareAt + 1] ?? null) : null;
const episodes = mode === '--go' ? Number(third) : 0;
const tuneAt = all.indexOf('--finetune');
const everyAt = all.indexOf('--every');
const train = tuneAt < 0 ? undefined : parseTrain({ dataset: all[tuneAt + 1], steps: all[tuneAt + 2] === undefined || all[tuneAt + 2].startsWith('--') ? undefined : Number(all[tuneAt + 2]), ...(everyAt < 0 ? {} : { checkpointsEvery: Number(all[everyAt + 1]) }) });

const tests = new KaggleModelTests({
  storeFile: path.join(USER_DATA, 'model-tests.json'),
  book: new AttemptBook({ file: path.join(USER_DATA, 'attempts.db') }),
  username: async () => (await readKaggleCredential()).username,
  driverFor: (slug, kernelText) => new KaggleDriver({ slug, runner: '', kernelText, gpu: true, private: true, title: slug.split('/')[1] }),
  inspect: async (id, revision) => inspectModel(createHubClient({ token: await readHubToken() }), id, revision),
  sources: () => readKernelSources(path.join(root, 'sim')),
  outputRoot: () => path.join(USER_DATA, 'model-tests'),
});

const request = parseRequest({ modelId: model, benchmark, episodes: mode === '--go' ? episodes : 1, runner: 'kaggle' });
const check = await tests.check(request, compareWith);
console.log(JSON.stringify({ compat: check.models.map((one) => ({ id: one.id, revision: one.revision })), gpuMinutes: check.gpuMinutes, budget: check.budgetLine }, null, 2));
for (const line of (check.compat ?? [])) console.log(line.line ?? JSON.stringify(line));
if (mode !== '--go') process.exit(0);

let run = await tests.start(request, compareWith, undefined, train);
console.log(`${new Date().toISOString()} ${run.state}: ${run.line} · ${run.sentence}`);
while (!FINAL_STATES.includes(run.state)) {
  await new Promise((resolve) => setTimeout(resolve, 120_000));
  run = await tests.poll(run.id);
  console.log(`${new Date().toISOString()} ${run.state}: ${run.line}`);
}
console.log(`final: ${run.state} · ${run.sentence}`);
if (run.state === 'done' && run.folder !== null) {
  const score = await scoreRun(run.folder, 'a');
  console.log(`a: ${score.successes}/${score.episodes} = ${(score.rate * 100).toFixed(1)}% [${(score.low * 100).toFixed(1)}, ${(score.high * 100).toFixed(1)}] ${score.method}`);
  if (compareWith !== null) {
    const b = await scoreRun(run.folder, 'b');
    console.log(`b: ${b.successes}/${b.episodes} = ${(b.rate * 100).toFixed(1)}%`);
    const compared = await compareModelTests({ folder: run.folder, label: 'a' }, { folder: run.folder, label: 'b' });
    console.log(`compare: ${compared.line ?? JSON.stringify(compared).slice(0, 300)}`);
  }
  console.log(`folder: ${run.folder}`);
}
