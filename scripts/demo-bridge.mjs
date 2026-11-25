#!/usr/bin/env node
/**
 * The live channel, measured end to end: a child's lines leave the launcher in the main process
 * and arrive in a page's own subscription through the preload a station uses.
 */
import { execFile } from 'node:child_process';
import { access, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const python = process.env['KEPLER_PYTHON'] ?? path.join(os.homedir(), '.capy/work/kepler-sim/.venv/bin/python');
if ((await access(python).catch(() => null)) === null) {
  console.error(`demo-bridge: no interpreter at ${python}. Set KEPLER_PYTHON to one with gym-pusht installed.`);
  process.exit(1);
}

const episodes = Number(process.env['KEPLER_ROLLOUT_EPISODES'] ?? '2');
const clean = await mkdtemp(path.join(tmpdir(), 'kepler-bridge-lab-'));
try {
  const launched = await run(
    process.execPath,
    [path.join(root, 'node_modules/electron/cli.js'), path.join(root, 'out/main/index.js')],
    {
      cwd: root,
      env: {
        ...process.env,
        KEPLER_BRIDGE: '1',
        KEPLER_ROLLOUT_EPISODES: String(episodes),
        KEPLER_PYTHON: python,
        KEPLER_PROFILE: path.join(clean, 'profile'),
        KEPLER_HIDDEN: '1',
        ELECTRON_DISABLE_SECURITY_WARNINGS: '1',
      },
      timeout: 300_000,
    },
  );
  const line = String(launched.stdout ?? '')
    .split('\n')
    .find((entry) => entry.startsWith('kepler-bridge: '));
  if (line === undefined) {
    console.error(`demo-bridge: no run in the output: ${String(launched.stdout ?? '').slice(0, 400)}`);
    process.exit(1);
  }
  const result = JSON.parse(line.slice('kepler-bridge: '.length));
  console.log(`demo-bridge: the page received ${result.received} events for ${result.attemptIds.length} attempt`);
  console.log(`demo-bridge: kinds ${result.kinds.join(', ')}`);
  console.log(`demo-bridge: ${result.verbatimTakes} of them carried a take object unchanged · load ${result.load.join(' ')} on ${os.cpus().length} cores`);
  const ok =
    result.received >= episodes &&
    result.verbatimTakes >= episodes &&
    result.kinds.includes('start') &&
    result.kinds.includes('take') &&
    result.kinds.includes('done') &&
    result.attemptIds.length === 1;
  console.log(`demo-bridge: verdict  ${ok ? 'ok' : 'not ok'}`);
  process.exitCode = ok ? 0 : 1;
} finally {
  await rm(clean, { recursive: true, force: true }).catch(() => undefined);
}
