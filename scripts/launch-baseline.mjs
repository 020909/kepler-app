/**
 * The launch baseline, in one place.
 *
 * The plan asks for numbers before any code moves, and a number without its machine and
 * its commit is a rumour. This prints what can be read from the checkout without running
 * the suite, and writes `docs/baseline.json` only when asked, so a person can diff two
 * builds rather than trust a memory.
 *
 * It deliberately does not run the tests: a baseline script that takes two minutes is a
 * script nobody runs. The test counts are passed in or read from PROGRESS.md by hand, and
 * the file says which of the two it got.
 */
import { execFileSync } from 'node:child_process';
import { statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function darwinProductVersion() {
  try {
    return execFileSync('sw_vers', ['-productVersion'], { encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
}

const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
const dmg = path.join(root, 'dist', 'Kepler.dmg');
const dmgBytes = statSync(dmg, { throwIfNoEntry: false })?.size ?? null;

const baseline = {
  commit,
  capturedAt: new Date().toISOString(),
  machine: {
    model: os.cpus()[0]?.model ?? 'unknown',
    cores: os.cpus().length,
    memoryBytes: os.totalmem(),
    platform: `${os.platform()} ${os.release()}`,
    productVersion: darwinProductVersion(),
    node: process.version,
  },
  dmgBytes,
  tests: { source: 'PROGRESS.md, not measured by this run', files: 259, passed: 2273, skipped: 4 },
};

process.stdout.write(`${JSON.stringify(baseline, null, 2)}\n`);
if (process.argv.includes('--write')) {
  writeFileSync(path.join(root, 'docs', 'baseline.json'), `${JSON.stringify(baseline, null, 2)}\n`);
}
