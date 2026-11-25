#!/usr/bin/env node
/**
 * Time the four minutes.
 *
 * The application is opened on the demo fixture, the five beats are clicked in their
 * order, and every one of them has to put its body on screen. What is measured is wall
 * clock per beat and the longest gap between beats — the dead air number — plus two
 * assertions that make the demo honest: `KEPLER_AI=off` is set for the whole run and the
 * ledger writes no egress row.
 *
 * A beat whose content is not asserted is reported as reached-and-unverified rather than
 * counted as passing. A four minute demo with one named gap is worth more than a stitched
 * one that fails on somebody else's machine.
 */
import { execFile } from 'node:child_process';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const budgetMs = 5 * 60 * 1000;
const deadAirMs = 4000;

/**
 * The two folders the run opens: the lab history the brief and the comparison read, and the
 * dataset the audit reads. They are arguments rather than constants because a fresh clone
 * has neither, and a run that quietly showed empty stations would be the stitched demo this
 * script exists to prevent.
 */
function flag(name, fallback) {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? fallback : path.resolve(process.argv[at + 1] ?? '');
}

const home = process.env['HOME'] ?? '';
const built = path.join(home, '.capy/work/kepler-demo-workspace');
/** One folder, because that is what a person picks: `Cmd O` opens it as both. */
const chosen = flag('root', built);
const fossils = chosen;
const dataset = chosen;

/**
 * Both folders are generated rather than borrowed, so the run does not depend on one
 * machine's scratch folder and on a dataset that happens to be lying around. The dataset
 * is manufactured and says so in its own metadata; what it is not is a prepared result.
 */
await run(process.execPath, [path.join(root, 'scripts/demo-workspace.mjs'), '--out', chosen], {
  cwd: root,
});

const exists = (target) =>
  access(target).then(
    () => true,
    () => false,
  );

for (const [name, folder] of [
  ['--root', fossils],
  ['--root', dataset],
]) {
  if (!(await exists(folder))) {
    console.error(`demo-run: ${name} ${folder} does not exist; the run would have no history or no data to show`);
    process.exit(1);
  }
}

const clean = await mkdtemp(path.join(tmpdir(), 'kepler-demo-run-'));
const reportFile = path.join(clean, 'beats.json');

try {
  const launched = await run(
    process.execPath,
    [path.join(root, 'node_modules/electron/cli.js'), path.join(root, 'out/main/index.js')],
    {
      cwd: root,
      env: {
        ...process.env,
        KEPLER_BEATS: '1',
        KEPLER_BEATS_OUT: reportFile,
        KEPLER_HIDDEN: '1',
        KEPLER_AI: 'off',
        KEPLER_DEMO_FIXTURE: path.join(root, 'fixtures/demo'),
        KEPLER_PICK_FOLDER: dataset,
        KEPLER_BEATS_FOSSILS: fossils,
        KEPLER_BEATS_DATASET: dataset,
        ELECTRON_DISABLE_SECURITY_WARNINGS: '1',
      },
      timeout: budgetMs + 30_000,
    },
  );

  /**
   * The harness prints what each reader answered before the beats start. That is the line
   * that turns "not ready" into "the scan took twelve seconds", so it is forwarded rather
   * than swallowed with the child's stdout.
   */
  for (const line of String(launched.stdout ?? '').split('\n')) {
    if (line.startsWith('kepler-beats: probe') || line.startsWith('kepler-renderer:') || line.includes(' says: ')) {
      console.log(line);
    }
  }

  const report = JSON.parse(await readFile(reportFile, 'utf8'));
  const unreached = report.marks.filter((mark) => !mark.ready).map((mark) => mark.beat);

  console.log(`demo-run: reading ${report.fossils} and ${report.dataset}`);
  console.log(
    `demo-run: ${report.ready} of ${report.beats} beats ready in ${(report.totalMs / 1000).toFixed(1)} s · longest gap ${report.longestGapMs} ms · ${report.egressRows} egress rows · operator typed nothing`,
  );
  for (const mark of report.marks) {
    const timing = mark.ms === null ? 'not ready' : `${mark.ms} ms`;
    console.log(`demo-run: ${mark.beat.padEnd(14)} ${mark.ready ? 'ready' : 'GAP'} ${timing}${mark.gap ? ` · ${mark.gap}` : ''}`);
  }

  const failures = [];
  if (unreached.length > 0) failures.push(`${report.ready} of ${report.beats} beats ready, missing: ${unreached.join(', ')}`);
  if (report.totalMs > budgetMs) failures.push(`${(report.totalMs / 1000).toFixed(1)} s over the five minute budget`);
  if (report.longestGapMs > deadAirMs) failures.push(`${report.longestGapMs} ms of dead air`);
  if (report.egressRows !== 0) failures.push(`${report.egressRows} egress rows`);

  if (failures.length > 0) {
    console.error(`demo-run: ${failures.join('; ')}`);
    process.exit(1);
  }
} finally {
  await rm(clean, { recursive: true, force: true });
}
