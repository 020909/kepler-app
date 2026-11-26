#!/usr/bin/env node
/**
 * The tag gate, from a shell, with the exit code carrying the verdict.
 *
 * The same function the surface presses, read from the same files: the suite the profile holds,
 * the registry beside it, and the verdict written back into the profile. Four lines and an exit
 * code, so a release script can ask the question without a window.
 *
 *   node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
 *     scripts/release-gate.mjs <id>@<suite-version> [--profile <directory>]
 *
 * Exit codes: 0 the release may go out, 1 it is refused, 2 the command was not asked properly.
 */
import { homedir } from 'node:os';
import path from 'node:path';
import { gateRelease } from '../src/main/releases/index.ts';

/** The profile the installed application uses on this platform, when none is named. */
function defaultProfile() {
  if (process.platform === 'darwin') return path.join(homedir(), 'Library', 'Application Support', 'Kepler');
  if (process.platform === 'win32') return path.join(process.env['APPDATA'] ?? homedir(), 'Kepler');
  return path.join(process.env['XDG_CONFIG_HOME'] ?? path.join(homedir(), '.config'), 'Kepler');
}

const args = process.argv.slice(2);
const at = args.indexOf('--profile');
const named = at === -1 ? null : args[at + 1];
const rest = args.filter((argument, index) => at === -1 || (index !== at && index !== at + 1));
const target = rest[0];

if (target === undefined) {
  console.log('usage     release-gate <id>@<suite-version> [--profile <directory>]');
  process.exit(2);
}
const cut = target.lastIndexOf('@');
if (cut <= 0 || cut === target.length - 1) {
  console.log('usage     release-gate <id>@<suite-version>, so the suite and the version it names');
  process.exit(2);
}

const id = target.slice(0, cut);
const suiteVersion = target.slice(cut + 1);
const userData = named ?? defaultProfile();

try {
  const verdict = await gateRelease({ userData, id, suiteVersion });
  for (const line of verdict.lines) console.log(line);
  for (const refusal of verdict.refusals) console.log(`refused   ${refusal.policy} · ${refusal.reason} · ${refusal.sentence}`);
  console.log(`verdict   written to ${path.join(userData, 'releases')}`);
  process.exit(verdict.ok ? 0 : 1);
} catch (error) {
  console.log(`release   refused: ${String(error.message ?? error)}`);
  process.exit(1);
}
