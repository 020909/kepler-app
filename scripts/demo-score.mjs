#!/usr/bin/env node
/**
 * The fit's other half, measured: a real checkpoint driving a real environment against the
 * controller it replaced.
 *
 * This is not a second arithmetic written for a harness. `scoreFit` submits two attempts through
 * the application's own launcher — the baseline first, the checkpoint second — reads the takes each
 * one wrote, and answers with `compareRuns`, the same code the Compare station uses. A checkpoint
 * that covers less than the controller is a reportable result, and the sentence says exactly that
 * rather than dressing it.
 *
 * It refuses rather than pretends: no interpreter and no checkpoint are both exits, because a
 * harness that invented either would be evidence of nothing.
 */
import { access, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const { Launcher } = await import('../src/main/launch/index.ts');
const { AttemptBook } = await import('../src/main/attempts/index.ts');
const { scoreFit } = await import('../src/main/fit/score.ts');
const { simScripts, simRoots } = await import('../src/main/sim/index.ts');

const python = process.env['KEPLER_PYTHON'] ?? path.join(os.homedir(), '.capy/work/kepler-sim/.venv/bin/python');
if ((await access(python).catch(() => null)) === null) {
  console.error(`demo-score: no interpreter at ${python}. Set KEPLER_PYTHON to one with gym-pusht installed.`);
  process.exit(1);
}

const checkpoint = process.env['KEPLER_CHECKPOINT'] ?? path.join(os.homedir(), '.capy/work/fresh-main/checkpoint.json');
if ((await access(checkpoint).catch(() => null)) === null) {
  console.error(`demo-score: no checkpoint at ${checkpoint}. Set KEPLER_CHECKPOINT to one a fit produced.`);
  process.exit(1);
}

const episodes = Number(process.env['KEPLER_SCORE_EPISODES'] ?? '10');
const workspace = await mkdtemp(path.join(tmpdir(), 'kepler-score-lab-'));
const book = new AttemptBook({ file: path.join(workspace, 'attempts.db') });
const events = [];
const launcher = new Launcher({ book, onEvent: (id, event) => events.push(`${id}:${event.kind}`) });

const percent = (value) => `${(value * 100).toFixed(1)} points`;
const estimate = (name, summary) =>
  summary.meanCoverage === null
    ? `${name} ${summary.episodes} takes, no interval (fewer than two takes)`
    : `${name} ${summary.episodes} takes, coverage ${summary.meanCoverage.value.toFixed(4)} (${summary.meanCoverage.low.toFixed(4)} to ${summary.meanCoverage.high.toFixed(4)})`;

try {
  const started = Date.now();
  const score = await scoreFit({
    launcher,
    python,
    repoRoot: root,
    checkpoint,
    into: path.join(workspace, 'score'),
    episodes,
    attemptId: (arm) => `score-demo-${arm}`,
    runner: simScripts(simRoots({ packaged: false, resourcesPath: '', cwd: root })).rollout,
  });
  const wall = Date.now() - started;

  console.log(`demo-score: ${path.basename(score.checkpoint)} driven, ${score.episodes} episodes per arm`);
  console.log(`demo-score: ${estimate('baseline', score.baseline)}`);
  console.log(`demo-score: ${estimate('learned ', score.learned)}`);
  if (score.comparison.delta !== null) {
    const delta = score.comparison.delta;
    console.log(`demo-score: difference ${percent(delta.difference)} (${percent(delta.low)} to ${percent(delta.high)}), ${delta.confidence} interval, ${delta.method}`);
  }
  console.log(`demo-score: ${score.comparison.resolved ? 'the interval excludes zero' : 'the interval includes zero, so these episodes cannot separate them'}`);
  console.log(`demo-score: ${score.comparison.sentence}`);
  console.log(`demo-score: attempts ${score.attempts.join(', ')}; ${events.length} events on the attempt channel`);
  console.log(`demo-score: ${(wall / 1000).toFixed(1)} s wall, load ${os.loadavg().map((value) => value.toFixed(2)).join(' ')} on ${os.cpus().length} cores`);

  const ended = score.attempts.every((id) => book.read(id).state === 'exited');
  if (!ended) {
    console.error('demo-score: an attempt is not exited in the book, so the measurement rests on a run that did not finish');
    process.exitCode = 1;
  }
} finally {
  book.close();
  await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
}
