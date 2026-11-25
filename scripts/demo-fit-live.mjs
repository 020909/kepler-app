#!/usr/bin/env node
/**
 * One fit, from the page to Kaggle and back, with the measurement attached.
 *
 * The claim this settles is narrow and has been open since the fit landed: that a fit has been
 * submitted *from the application*. So the page calls `window.kepler.submitFit`, the registered
 * channel records it, the runner hands it to the remote launcher, and the Kaggle driver pushes a
 * kernel — nothing in between is stitched by this script. What the script adds is the second
 * process: a fresh launch that opens the same profile, holds no sighting of its own, and still shows
 * the row, which is the queued job whose view the window lost.
 *
 * It prints the four sentences a person would read, and refuses to pretend about any of them.
 */
import { execFile } from 'node:child_process';
import { access, mkdir, readFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

const launch = async (mode, environment) => {
  const answer = await run(
    process.execPath,
    [path.join(root, 'node_modules/electron/cli.js'), path.join(root, 'out/main/index.js')],
    {
      cwd: root,
      env: {
        ...process.env,
        KEPLER_FIT_LIVE: mode,
        KEPLER_HIDDEN: '1',
        ELECTRON_DISABLE_SECURITY_WARNINGS: '1',
        ...environment,
      },
      timeout: 45 * 60 * 1000,
      maxBuffer: 32 * 1024 * 1024,
    },
  ).catch((error) => ({ stdout: String(error.stdout ?? ''), stderr: String(error.stderr ?? '') }));
  return { stdout: String(answer.stdout ?? ''), stderr: String(answer.stderr ?? '') };
};

/**
 * A profile that survives the run, because the interpreter the application builds for itself lives in
 * one: a throwaway profile would rebuild a virtual environment before every measurement, which is
 * three minutes of a shared laptop for nothing.
 */
const profile = process.env['KEPLER_FIT_PROFILE'] ?? path.join(os.homedir(), '.capy/work/kepler-fit-live-profile');
await mkdir(profile, { recursive: true });
const takes = path.join(profile, 'fits');
const slug = process.env['KEPLER_FIT_SLUG'] ?? 'alymaknojiya/kepler-fit-live';

console.log(`demo-fit: profile ${profile}`);
console.log(`demo-fit: kernel ${slug}`);

try {
  const first = await launch('run', { KEPLER_PROFILE: profile, KEPLER_FIT_TAKES: takes });
  const line = first.stdout.split('\n').find((entry) => entry.startsWith('kepler-fit: '));
  if (line === undefined) {
    console.error(`demo-fit: no run in the output. stdout ${first.stdout.slice(-600)} stderr ${first.stderr.slice(-600)}`);
    process.exit(1);
  }
  const run_ = JSON.parse(line.slice('kepler-fit: '.length));

  const sentence = (label, text) => console.log(`demo-fit: ${label.padEnd(9)}${text}`);
  sentence('submit', `${run_.attemptId} is ${run_.waiting.state}${run_.waiting.note === null ? '' : ` — ${run_.waiting.note}`}`);
  if (run_.moved === null) sentence('moved', 'the service never said anything different from what submit recorded');
  else sentence('moved', `${run_.moved.state} — ${run_.moved.note ?? 'no note'}`);
  sentence('ended', run_.ended === null ? 'still in flight when the poll loop stopped' : `${run_.ended.state} — ${run_.ended.note ?? 'no note'}`);

  if (run_.environment !== undefined && run_.environment.python !== '') {
    sentence('env', `${run_.environment.python}${run_.environment.builtMs === null ? ' (already built)' : ` (built in ${(run_.environment.builtMs / 1000).toFixed(1)} s)`}`);
  }
  if (run_.score !== null) {
    sentence('checkpoint', run_.score.checkpoint);
    sentence('sentence', run_.score.comparison.sentence);
    sentence('arms', `${run_.score.attempts.join(', ')} over ${run_.score.episodes} episodes each`);
    const baseline = run_.score.baseline.meanCoverage;
    const learned = run_.score.learned.meanCoverage;
    if (baseline !== null && learned !== null) {
      sentence('coverage', `baseline ${baseline.value.toFixed(4)} (${baseline.low.toFixed(4)} to ${baseline.high.toFixed(4)}) · learned ${learned.value.toFixed(4)} (${learned.low.toFixed(4)} to ${learned.high.toFixed(4)})`);
    }
  } else {
    sentence('score', 'no measurement: the attempt did not end exited, so there was nothing to drive');
  }

  const own = (run_.queue ?? []).find((row) => row.attemptId === run_.attemptId);
  sentence('queue', own === undefined ? 'the attempt is missing from its own queue' : `${own.state} · service ${own.service} · last seen ${own.lastSeenAt ?? 'never'} · ${own.lines} lines`);

  /**
   * The second process: no launcher, no sightings, the same profile. A row that survives this is a
   * row the record carries rather than a row the window remembered.
   */
  const second = await launch('queue', { KEPLER_PROFILE: profile });
  const rowLine = second.stdout.split('\n').find((entry) => entry.startsWith('kepler-fit-queue: '));
  const cold = rowLine === undefined ? [] : JSON.parse(rowLine.slice('kepler-fit-queue: '.length));
  const forgotten = cold.find((row) => row.attemptId === run_.attemptId);
  sentence('lost-view', forgotten === undefined ? 'the attempt vanished from a cold queue, which is the failure this exists to catch' : `${forgotten.state} · last seen ${forgotten.lastSeenAt ?? 'never (this process never saw it)'} · ${forgotten.service}`);

  /**
   * The token rule, checked against everything the run wrote rather than against the code that was
   * supposed to apply it.
   */
  const credential = JSON.parse(await readFile(path.join(os.homedir(), '.kaggle', 'kaggle.json'), 'utf8'));
  const files = [];
  const walk = async (directory) => {
    for (const entry of await readdir(directory, { withFileTypes: true }).catch(() => [])) {
      const at = path.join(directory, entry.name);
      if (entry.isDirectory()) await walk(at);
      else files.push(at);
    }
  };
  await walk(profile);
  let leaked = 0;
  for (const file of files) {
    if ((await readFile(file, 'utf8').catch(() => '')).includes(credential.key)) leaked += 1;
  }
  sentence('token', `${leaked} of ${files.length} files carry the key`);

  sentence('wall', `${(run_.wallMs / 1000).toFixed(1)} s · ${run_.polls.length} polls · load ${run_.load.map((value) => value.toFixed(2)).join(' ')} on ${os.cpus().length} cores`);

  const ok =
    run_.waiting.state === 'starting' &&
    run_.ended !== null &&
    run_.ended.state === 'exited' &&
    run_.score !== null &&
    leaked === 0 &&
    forgotten !== undefined;
  sentence('verdict', ok ? 'ok' : 'not ok');
  process.exitCode = ok ? 0 : 1;
} finally {
  /** The takes stay; nothing else does. A profile with an interpreter in it is worth keeping. */
  await rm(profile, { recursive: false, force: true }).catch(() => undefined);
}
