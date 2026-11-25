#!/usr/bin/env node
/**
 * The step's acceptance: a real rollout, launched by the application's own launcher, read back
 * from the record and from the take files it wrote.
 *
 * It refuses rather than pretends. No interpreter, no run: the point of this harness is that the
 * product can start a simulation and end up with episodes on disk, and a harness that faked any
 * part of that would be evidence of nothing.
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
if (await access(python).catch(() => null) === null) {
  console.error(`demo-rollout: no interpreter at ${python}. Set KEPLER_PYTHON to one with gym-pusht installed.`);
  process.exit(1);
}

const episodes = Number(process.env['KEPLER_ROLLOUT_EPISODES'] ?? '3');
const clean = await mkdtemp(path.join(tmpdir(), 'kepler-rollout-lab-'));
try {
  const launched = await run(
    process.execPath,
    [path.join(root, 'node_modules/electron/cli.js'), path.join(root, 'out/main/index.js')],
    {
      cwd: root,
      env: {
        ...process.env,
        KEPLER_ROLLOUT: '1',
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
    .find((entry) => entry.startsWith('kepler-rollout: '));
  if (line === undefined) {
    console.error(`demo-rollout: the application printed no run: ${String(launched.stdout ?? '').slice(0, 400)}`);
    process.exit(1);
  }
  const result = JSON.parse(line.slice('kepler-rollout: '.length));
  console.log(`demo-rollout: ${result.takes} of ${episodes} episodes wrote a take, ${result.lines} lines read`);
  console.log(`demo-rollout: attempt ${result.state} exit ${result.exitCode} · ${result.steps} steps · ${result.wallMs} ms`);
  console.log(
    `demo-rollout: mean coverage ${result.meanCoverage} · best ${result.bestCoverage} · ${result.successes} crossed the success threshold · load ${result.load.join(' ')} on ${os.cpus().length} cores`,
  );
  console.log(`demo-rollout: comparison ${result.comparison.sentence}`);
  const ok = result.state === 'exited' && result.exitCode === 0 && result.takes === episodes && result.lines >= episodes;
  console.log(`demo-rollout: verdict  ${ok ? 'ok' : 'not ok'}`);
  process.exitCode = ok ? 0 : 1;
} finally {
  await rm(clean, { recursive: true, force: true }).catch(() => undefined);
}
