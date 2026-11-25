#!/usr/bin/env node
/**
 * One sweep, from a definition to a promoted winner, through the application's own channels.
 *
 * The page saves the definition, runs it, watches the progress channel, and promotes what won. Each
 * run is an ordinary attempt with its own identity, its own bill and its own checkpoint — the sweep
 * is the question, not a second kind of job — and the record states how many GPU sessions it spent,
 * because a sweep is the one object here that spends somebody's quota N times without being asked N.
 */
import { execFile } from 'node:child_process';
import { mkdir, readFile, readdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const profile = process.env['KEPLER_SWEEP_PROFILE'] ?? path.join(os.homedir(), '.capy/work/kepler-fit-live-profile');
await mkdir(profile, { recursive: true });

const launched = await run(
  process.execPath,
  [path.join(root, 'node_modules/electron/cli.js'), path.join(root, 'out/main/index.js')],
  {
    cwd: root,
    env: {
      ...process.env,
      KEPLER_SWEEP_LIVE: '1',
      KEPLER_PROFILE: profile,
      KEPLER_HIDDEN: '1',
      ELECTRON_DISABLE_SECURITY_WARNINGS: '1',
    },
    timeout: 60 * 60 * 1000,
    maxBuffer: 32 * 1024 * 1024,
  },
).catch((error) => ({ stdout: String(error.stdout ?? ''), stderr: String(error.stderr ?? '') }));

const line = String(launched.stdout ?? '')
  .split('\n')
  .find((entry) => entry.startsWith('kepler-sweep-run: '));
if (line === undefined) {
  console.error(`demo-sweep: no run in the output. stdout ${String(launched.stdout ?? '').slice(-800)} stderr ${String(launched.stderr ?? '').slice(-800)}`);
  process.exit(1);
}

const result = JSON.parse(line.slice('kepler-sweep-run: '.length));
const say = (label, text) => console.log(`demo-sweep: ${label.padEnd(9)}${text}`);

say('definition', `${result.definition.id} · ${result.definition.knobs.map((knob) => `${knob.name} ${knob.values.join('/')}`).join(' · ')} · ${result.definition.metric.name} better ${result.definition.metric.direction}`);
for (const entry of result.record.runs) {
  const values = Object.entries(entry.values).map(([name, value]) => `${name} ${value}`).join(', ');
  say('run', `${entry.attemptId} · ${values} · ${entry.state} · ${entry.metric === null ? `no metric: ${entry.reason}` : entry.metric.toFixed(4)}${entry.gpu ? ' · GPU' : ''}`);
}
say('sentence', result.sentence);
say('promoted', result.promoted ?? 'nothing was promoted, because no run produced a winner');
say('progress', `${result.progress.length} events: ${result.progress.map((event) => event.kind).join(', ')}`);
say('wall', `${(result.wallMs / 1000).toFixed(1)} s · load ${result.load.map((value) => value.toFixed(2)).join(' ')} on ${os.cpus().length} cores`);

/** The token rule, checked against what the sweep wrote rather than against what it intended. */
const credential = JSON.parse(await readFile(path.join(os.homedir(), '.kaggle', 'kaggle.json'), 'utf8'));
const files = [];
const walk = async (directory) => {
  for (const entry of await readdir(directory, { withFileTypes: true }).catch(() => [])) {
    const at = path.join(directory, entry.name);
    if (entry.isDirectory()) await walk(at);
    else files.push(at);
  }
};
await walk(path.join(profile, 'fits'));
let leaked = 0;
for (const file of files) if ((await readFile(file, 'utf8').catch(() => '')).includes(credential.key)) leaked += 1;
say('token', `${leaked} of ${files.length} files carry the key`);

const ok =
  result.record.runs.length === result.definition.knobs[0].values.length &&
  result.record.runs.every((entry) => entry.gpu) &&
  result.record.runs.some((entry) => entry.metric !== null) &&
  result.promoted !== null &&
  result.progress.some((event) => event.kind === 'run-ended') &&
  leaked === 0;
say('verdict', ok ? 'ok' : 'not ok');
process.exitCode = ok ? 0 : 1;
