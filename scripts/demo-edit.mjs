#!/usr/bin/env node
/**
 * The acting half, performed by keystroke, and the run sheet it produces.
 *
 * `demo:keys` proved the frame. This proves the editor: judge a take, open the actions,
 * choose the exclusion, read the smaller number before confirming, back out without acting,
 * confirm, and the number on screen moves before the next key. Then open the actions again,
 * because an action that can only be run once is a demo rather than an editor.
 *
 * The folder is prepared here — a v3 export made for the demo, and the pin the window is
 * opened onto — and everything after that is the real path: the real channel, the real keys.
 */
import { execFile } from 'node:child_process';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { homedir, loadavg, tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const built = path.join(homedir(), '.capy/work/kepler-edit-workspace');

function flag(name, fallback) {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? fallback : path.resolve(process.argv[at + 1] ?? '');
}

const chosen = flag('root', built);
await access(path.join(chosen, 'meta', 'info.json')).catch(async () => {
  console.log(`demo-edit: ${chosen} holds no dataset; making one from the demo fixture`);
  await run(process.execPath, [path.join(root, 'scripts/demo-workspace.mjs'), '--out', chosen], { cwd: root });
});

const clean = await mkdtemp(path.join(process.env['KEPLER_EDIT_KEEP'] ?? tmpdir(), 'kepler-demo-edit-'));
const reportFile = path.join(clean, 'edit.json');
const profile = path.join(clean, 'profile');

try {
  const launched = await run(
    process.execPath,
    [path.join(root, 'node_modules/electron/cli.js'), path.join(root, 'out/main/index.js')],
    {
      cwd: root,
      env: {
        ...process.env,
        KEPLER_EDIT: '1',
        KEPLER_PROFILE: profile,
        KEPLER_EDIT_OUT: reportFile,
        KEPLER_PICK_FOLDER: chosen,
        KEPLER_HIDDEN: '1',
        KEPLER_AI: 'off',
        ELECTRON_DISABLE_SECURITY_WARNINGS: '1',
      },
      timeout: 240_000,
    },
  );

  for (const line of String(launched.stdout ?? '').split('\n')) {
    if (line.startsWith('kepler-')) console.log(line);
  }

  const report = JSON.parse(await readFile(reportFile, 'utf8'));
  const gaps = report.marks.filter((mark) => mark.ready !== true);
  const wrong = report.marks.filter((mark) => mark.assertion !== null && mark.assertion.passed !== true);

  console.log(`demo-edit: ${report.marks.length - gaps.length} of ${report.marks.length} keys answered · ${wrong.length === 0 ? 'every assertion held' : `${wrong.length} assertion(s) wrong`}`);
  for (const mark of gaps) console.log(`demo-edit: GAP ${mark.press} (${mark.keys}) · ${mark.reason ?? 'nothing appeared'}`);
  for (const mark of wrong) console.log(`demo-edit: WRONG ${mark.press} · ${mark.assertion.what} · saw ${JSON.stringify(mark.assertion.actual)}`);
  console.log(`demo-edit: preview ${report.preview === null ? 'never shown' : JSON.stringify(report.preview.slice(0, 120))}`);
  console.log(`demo-edit: receipt ${report.receipt === null ? 'never shown' : JSON.stringify(report.receipt.slice(0, 200))}`);
  console.log(`demo-edit: confirm to screen ${report.confirmedMs === null ? 'GAP' : `${report.confirmedMs} ms`} · budget 1000 ms`);
  console.log(`demo-edit: pin byte identical ${report.pinUnchanged ? 'yes' : 'NO'} · exclusion rows ${report.rows} · escape wrote nothing ${report.escapedClean ? 'yes' : 'NO'}`);

  const verdict =
    gaps.length === 0 &&
    wrong.length === 0 &&
    report.pinUnchanged === true &&
    report.rows === 1 &&
    report.escapedClean === true &&
    typeof report.confirmedMs === 'number' &&
    report.confirmedMs < 1000;
  /**
   * The load the run happened at, printed with the verdict before it.
   *
   * A harness that fails on a contended machine and only says "not ok" is a harness whose
   * failures are unattributable. The frames test learned this first; this is the same rule.
   */
  console.log(`demo-edit: load ${loadavg().map((value) => value.toFixed(2)).join(' ')} (1, 5, 15 minutes)`);
  console.log(`demo-edit: verdict  ${verdict ? 'ok' : 'not ok'}`);
  process.exitCode = verdict ? 0 : 1;
} finally {
  await rm(clean, { recursive: true, force: true }).catch(() => undefined);
}
