#!/usr/bin/env node
/**
 * Perform the four minutes with keys, and print the run sheet it produces.
 *
 * The order is the demo's order. Each step names what a person does, the keys it is, how
 * long the screen took to answer, and where a key did nothing at all. The folder a person
 * chooses comes through the picker channel; a machine cannot answer a dialog, so the run
 * supplies the answer the dialog would give and everything after that is the real path.
 */
import { execFile } from 'node:child_process';
import { access, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const built = path.join(homedir(), '.capy/work/kepler-demo-workspace');

function flag(name, fallback) {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? fallback : path.resolve(process.argv[at + 1] ?? '');
}

const chosen = flag('root', built);
await access(chosen).catch(() => {
  console.error(`demo-keys: ${chosen} does not exist; run pnpm demo:run once, or pass --root`);
  process.exit(1);
});

const clean = await mkdtemp(path.join(process.env['KEPLER_KEYS_KEEP'] ?? tmpdir(), 'kepler-demo-keys-'));
const reportFile = path.join(clean, 'keys.json');
const reopenFile = path.join(clean, 'reopen.json');
/** One profile for both launches, or the "restart" would be a different application. */
const profile = path.join(clean, 'profile');
await mkdir(profile, { recursive: true });

try {
  const launched = await run(
    process.execPath,
    [path.join(root, 'node_modules/electron/cli.js'), path.join(root, 'out/main/index.js')],
    {
      cwd: root,
      env: {
        ...process.env,
        KEPLER_KEYS: '1',
        KEPLER_PROFILE: profile,
        KEPLER_KEYS_OUT: reportFile,
        KEPLER_KEYS_PROPOSAL: 'refused',
        KEPLER_PICK_FOLDER: chosen,
        KEPLER_HIDDEN: '1',
        KEPLER_AI: 'off',
        ELECTRON_DISABLE_SECURITY_WARNINGS: '1',
      },
      timeout: 180_000,
    },
  );

  for (const line of String(launched.stdout ?? '').split('\n')) {
    if (line.startsWith('kepler-')) console.log(line);
  }

  const report = JSON.parse(await readFile(reportFile, 'utf8'));
  const gaps = report.marks.filter((mark) => !mark.ready);
  console.log(`demo-keys: ${report.marks.length - gaps.length} of ${report.marks.length} keys answered · judged ${report.judged || 'nothing'}`);
  for (const mark of gaps) console.log(`demo-keys: GAP ${mark.press} (${mark.keys}) · ${mark.reason ?? 'nothing appeared'}`);

  /**
   * The restart, on the same profile. Nothing in it records a verdict, so a ring here came
   * out of the record rather than out of the session that wrote it.
   */
  const reopened = await run(
    process.execPath,
    [path.join(root, 'node_modules/electron/cli.js'), path.join(root, 'out/main/index.js')],
    {
      cwd: root,
      env: {
        ...process.env,
        KEPLER_REOPEN: '1',
        KEPLER_KEYS_OUT: reopenFile,
        KEPLER_PROFILE: profile,
        KEPLER_PICK_FOLDER: chosen,
        KEPLER_HIDDEN: '1',
        KEPLER_AI: 'off',
        ELECTRON_DISABLE_SECURITY_WARNINGS: '1',
      },
      timeout: 120_000,
    },
  );
  for (const line of String(reopened.stdout ?? '').split('\n')) {
    if (line.startsWith('kepler-')) console.log(line);
  }
  const after = JSON.parse(await readFile(reopenFile, 'utf8'));
  const ring = after.judged.length > 0;
  console.log(
    `demo-keys: restart · ring ${ring ? 'still there' : 'gone'} · recorded ${report.judged || 'nothing'} · after restart ${after.judged.map((mark) => `${mark.episode}:${mark.value}:${mark.reason}`).join(',') || 'nothing'}`,
  );

  /**
   * The verifier, in the run: a bundle from the application's own writer, checked by a
   * program with no application, no network and no Python.
   */
  const bundled = await run(process.execPath, ['--experimental-strip-types', '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', path.join(root, 'scripts/demo-bundle.mjs')], { cwd: root });
  for (const line of String(bundled.stdout ?? '').trim().split('\n')) console.log(line);

  if (gaps.length > 0 || !ring) process.exit(1);
} finally {
  if (process.env['KEPLER_KEYS_KEEP']) console.log(`demo-keys: profile kept at ${profile}`);
  else await rm(clean, { recursive: true, force: true });
}
