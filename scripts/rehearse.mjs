#!/usr/bin/env node
/**
 * The refusal rehearsal: six claims, four refused by name, and an exit code.
 *
 * This is the demo's last beat as something a stranger runs, and it is now a thin caller: the six
 * cases live in `src/main/rehearsal/index.ts`, where the window calls them too, so the lines CI
 * prints and the lines the app shows cannot drift apart. What this script adds is the verifier —
 * `bin/kepler-verify.mjs`, the standalone one a stranger runs with no application installed — and
 * the exit code.
 *
 *   pnpm rehearse [<folder>] [<bundle>]
 *
 * `folder` is where the evidence and the ledger live, made if it is not there. `bundle` is a bundle
 * to verify for the last claim, defaulting to the one this run writes.
 *
 * It runs on Node's type stripping, like `pnpm demo:bundle`, so the rehearsal calls the
 * application's own functions rather than a copy of them.
 */
import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { runRehearsal } from '../src/main/rehearsal/index.ts';

const run = promisify(execFile);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

const folder = path.resolve(process.argv[2] ?? path.join(homedir(), '.capy/work/kepler-rehearsal'));
const givenBundle = process.argv[3] === undefined ? null : path.resolve(process.argv[3]);

const EXIT_HELD = 0;
const EXIT_BROKEN = 1;

const line = (label, verdict, sentence) =>
  `${(label === '' ? 'rehearsal' : label).padEnd(12)}${verdict.padEnd(10)}${sentence}`;

/**
 * The stranger's verifier: a child process over the standalone script, and its own verdict line.
 *
 * It is deliberately not the app's admission path. A bundle is worth carrying only if somebody with
 * none of this installed can check it, and the rehearsal's last case is the one that proves it.
 */
async function verifyBundle(directory) {
  const checked = await run(process.execPath, [path.join(root, 'bin/kepler-verify.mjs'), directory], {
    cwd: root,
  }).catch((error) => ({ stdout: String(error.stdout ?? ''), stderr: String(error.stderr ?? '') }));
  const verdict = checked.stdout
    .split('\n')
    .find((one) => one.startsWith('verdict'))
    ?.replace('verdict', '')
    .trim();
  const refused = (verdict ?? '').startsWith('refused');
  return {
    accepted: !refused,
    sentence: refused
      ? (verdict ?? '').replace(/^refused:\s*/, '')
      : 'the verifier accepted a bundle whose evidence is gone',
  };
}

async function main() {
  const result = await runRehearsal({
    folder,
    verifyBundle,
    ...(givenBundle === null ? {} : { bundle: givenBundle }),
  });

  const target = givenBundle ?? result.bundle;
  console.log(line('', '', `folder ${folder}`));
  console.log(line('', '', `bundle ${target}`));
  console.log('');
  for (const one of result.lines) {
    console.log(one);
  }
  console.log('');

  if (result.verdict.broken.length === 0) {
    console.log(`rehearsal ${result.verdict.sentence}`);
    process.exit(EXIT_HELD);
  }
  // The exit code is the rehearsal's own verdict, so a build that accepted what it should
  // have refused fails even when every line above it reads fine.
  console.error(`rehearsal ${result.verdict.sentence}`);
  for (const broken of result.verdict.broken) {
    console.error(
      `rehearsal claim ${broken.number} ${broken.expect === 'refused' ? 'should have been refused' : 'should have been accepted'}: ${broken.sentence}`,
    );
  }
  process.exit(EXIT_BROKEN);
}

await main();
