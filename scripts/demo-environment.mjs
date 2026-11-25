#!/usr/bin/env node
/**
 * The whole environment chain, run for real: build one from nothing, resolve it the way a run
 * does, and start an episode with it.
 *
 * No stub. The point is whether a machine with no developer folders can run a simulation, and a
 * harness that pretended to install would answer a different question.
 */
import { execFile } from 'node:child_process';
import { access, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
/** Null means the application finds an interpreter by asking each one's version. */
const base = process.env['KEPLER_BASE_PYTHON'] ?? null;
if (base !== null && (await access(base).catch(() => null)) === null) {
  console.error(`demo-environment: no base interpreter at ${base}. Set KEPLER_BASE_PYTHON to one, or unset it.`);
  process.exit(1);
}

const clean = await mkdtemp(path.join(tmpdir(), 'kepler-env-run-'));
try {
  const launched = await run(
    process.execPath,
    [path.join(root, 'node_modules/electron/cli.js'), path.join(root, 'out/main/index.js')],
    {
      cwd: root,
      env: {
        ...process.env,
        KEPLER_ENVIRONMENT: '1',
        KEPLER_ROLLOUT_EPISODES: '1',
        ...(base === null ? {} : { KEPLER_BASE_PYTHON: base }),
        KEPLER_PROFILE: path.join(clean, 'profile'),
        KEPLER_HIDDEN: '1',
        ELECTRON_DISABLE_SECURITY_WARNINGS: '1',
      },
      timeout: 900_000,
      maxBuffer: 8 * 1024 * 1024,
    },
  );
  const line = String(launched.stdout ?? '')
    .split('\n')
    .find((entry) => entry.startsWith('kepler-environment: '));
  if (line === undefined) {
    console.error(`demo-environment: no run in the output: ${String(launched.stdout ?? '').slice(0, 600)}`);
    process.exit(1);
  }
  const result = JSON.parse(line.slice('kepler-environment: '.length));
  console.log(`demo-environment: base ${result.base} (python ${result.baseVersion})`);
  for (const tried of result.tried) {
    if (tried.command !== result.base) console.log(`demo-environment: passed over ${tried.command} (${tried.version ?? 'not there or would not answer'})`);
  }
  for (const step of result.stepTexts) console.log(`demo-environment: step  ${step}`);
  console.log(`demo-environment: the environment was built from nothing: ${result.builtFromNothing}`);
  console.log(
    `demo-environment: build ${Math.round(result.buildMs / 100) / 10} s, run ${result.runMs} ms, ${result.takes} take, attempt ${result.state} exit ${result.exitCode}, load ${result.load.join(' ')} on ${os.cpus().length} cores`,
  );
  const ok = result.builtFromNothing === true && result.takes >= 1 && result.state === 'exited' && result.exitCode === 0;
  console.log(`demo-environment: verdict  ${ok ? 'ok' : 'not ok'}`);
  process.exitCode = ok ? 0 : 1;
} finally {
  await rm(clean, { recursive: true, force: true }).catch(() => undefined);
}
