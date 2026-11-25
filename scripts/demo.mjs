#!/usr/bin/env node
/**
 * pnpm demo: open the application on the committed fixture and prove it refuses, with
 * no model, no network and no Python.
 *
 * The script does two things. It runs the deterministic demo pass in the application's
 * own main process, where the refusal either happens or does not; and it times how long
 * the window takes to appear, because a demo that opens in four minutes is not a demo.
 *
 * Output is one JSON line so CI can assert on it rather than on prose.
 */
import { spawn } from 'node:child_process';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const budgetMs = 90_000;

const child = spawn(
  process.execPath,
  [path.join(root, 'node_modules/electron/cli.js'), path.join(root, 'out/main/index.js')],
  {
    cwd: root,
    env: {
      ...process.env,
      KEPLER_DEMO: '1',
      KEPLER_DEMO_FIXTURE: path.join(root, 'fixtures/demo'),
      KEPLER_AI: 'off',
      ELECTRON_DISABLE_SECURITY_WARNINGS: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  },
);

let stdout = '';
let stderr = '';
child.stdout.on('data', (chunk) => (stdout += chunk));
child.stderr.on('data', (chunk) => (stderr += chunk));

const timeout = setTimeout(() => {
  child.kill('SIGKILL');
}, budgetMs + 20_000);

child.on('exit', (code) => {
  clearTimeout(timeout);
  const report = stdout
    .split('\n')
    .filter((line) => line.startsWith('kepler-demo: '))
    .map((line) => line.slice('kepler-demo: '.length))
    .join('');
  let parsed = null;
  try {
    parsed = JSON.parse(report);
  } catch {
    parsed = null;
  }

  if (parsed === null) {
    console.error(`demo: the application printed no report. exit ${code}`);
    if (stderr.trim() !== '') console.error(stderr.trim().split('\n').slice(-12).join('\n'));
    process.exit(1);
  }

  const failures = [];
  if (parsed.wrongKeyRefused !== true) failures.push('the wrong-key proposal was not refused');
  if (parsed.retargetedRenders !== true) failures.push('the retargeted proposal did not render');
  if (parsed.retargetedCloses !== true) failures.push('the retargeted proposal did not close the diagnostic');
  if (parsed.egressRows !== 0) failures.push(`${parsed.egressRows} egress rows were written`);
  if (parsed.windowReadyMs === null) failures.push('the window never became ready');
  else if (parsed.windowReadyMs > budgetMs) failures.push(`the window took ${parsed.windowReadyMs} ms`);

  console.log(
    `demo: fixture ok · wrong key refused · retargeted closes · ${parsed.egressRows} egress rows · window ready in ${parsed.windowReadyMs} ms`,
  );
  if (failures.length > 0) {
    console.error(`demo: ${failures.join('; ')}`);
    process.exit(1);
  }
  process.exit(0);
});
