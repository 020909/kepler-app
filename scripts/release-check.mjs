#!/usr/bin/env node
/**
 * Release check: boot the packaged application from a clean directory and prove it is
 * complete.
 *
 * The dmg's exit code says nothing about whether the app inside it works, and an app
 * that opens a blank window, or one whose native module was left out of the bundle, is
 * worse than no dmg. So this launches the packaged binary from outside the repository,
 * in a throwaway profile, and asserts two things: the window loaded, and the database
 * module opened.
 */
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const binary = path.join(root, 'dist/Kepler.app/Contents/MacOS/Kepler');
const budgetMs = 90_000;

/**
 * The artefact's own timestamp and size, printed before anything is launched. A stale
 * bundle that passes every check is the one way a broken dmg ships, and a check cannot
 * tell a fresh bundle from an old one unless it says which file it opened.
 */
const dmg = path.join(root, 'dist/Kepler.dmg');
const artefact = await stat(dmg).catch(() => null);
if (artefact === null) {
  console.error('release: dist/Kepler.dmg does not exist. Run `pnpm run package` first.');
  process.exit(1);
}
console.log(
  `release: dist/Kepler.dmg · ${(artefact.size / 1_000_000).toFixed(1)} MB · built ${artefact.mtime.toISOString()}`,
);

/**
 * The CSP is asserted rather than inferred from a working render, because the renderer
 * only applies it on a packaged load: a wrong directive passes in dev and ships.
 */
const packagedHtml = await readFile(
  path.join(root, 'dist/Kepler.app/Contents/Resources/app/out/renderer/index.html'),
  'utf8',
);
const csp = /content="([^"]*Content-Security-Policy[^"]*)"/.exec(packagedHtml)?.[1] ?? '';
const requiredCsp = [
  "default-src 'self'",
  "script-src 'self'",
  "img-src 'self' data:",
  "font-src 'self' data:",
];
const missingCsp = requiredCsp.filter((directive) => !packagedHtml.includes(directive));
if (missingCsp.length > 0) {
  console.error(`release: the packaged page is missing ${missingCsp.join(', ')}`);
  process.exit(1);
}

/**
 * The build's identity: the version, the commit and the time, in the three places a person or a
 * program can ask. `app.getVersion()` reads the resources' `package.json`, Finder and About read
 * `Info.plist`, and `build-info.json` is the record both were written from — so a bundle whose three
 * answers disagree is a build whose name is a rumour.
 *
 * `Kepler --version` is not asserted here: this build has no handler for it, so the binary boots the
 * window instead of printing, and a check that opens a window on somebody's screen to answer a
 * question is worse than the question. That handler is reported to the owner of the main process.
 */
const identityFile = path.join(root, 'dist/Kepler.app/Contents/Resources/app/build-info.json');
let identity;
try {
  identity = JSON.parse(await readFile(identityFile, 'utf8'));
} catch (error) {
  console.error(`release: the bundle has no readable build-info.json (${String(error)}), so it cannot say what it is`);
  process.exit(1);
}
const shippedVersion = JSON.parse(await readFile(path.join(root, 'dist/Kepler.app/Contents/Resources/app/package.json'), 'utf8')).version;
const plist = await readFile(path.join(root, 'dist/Kepler.app/Contents/Info.plist'), 'utf8');
const plistVersion = /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]*)<\/string>/.exec(plist)?.[1] ?? '';
const plistCommit = /<key>CFBundleVersion<\/key>\s*<string>([^<]*)<\/string>/.exec(plist)?.[1] ?? '';
const builtAt = Date.parse(identity.builtAt ?? '');
const disagreement = [
  identity.version === undefined ? 'build-info.json has no version' : null,
  identity.commit === undefined ? 'build-info.json has no commit' : null,
  Number.isNaN(builtAt) ? 'build-info.json has no parseable build time' : null,
  shippedVersion === identity.version ? null : `the bundle's package.json says ${String(shippedVersion)} and build-info.json says ${String(identity.version)}`,
  plistVersion === identity.version ? null : `Info.plist says ${plistVersion || 'nothing'} and build-info.json says ${String(identity.version)}`,
  plistCommit === identity.commit ? null : `Info.plist records commit ${plistCommit || 'nothing'} and build-info.json says ${String(identity.commit)}`,
  Number.isNaN(builtAt) || Math.abs(artefact.mtime.getTime() - builtAt) < 3_600_000
    ? null
    : `the dmg was written at ${artefact.mtime.toISOString()} and the recorded build time is ${String(identity.builtAt)}`,
].filter((entry) => entry !== null);
if (disagreement.length > 0) {
  for (const line of disagreement) console.error(`release: ${line}`);
  process.exit(1);
}
console.log(`release: identity ${identity.version} · ${identity.commit}${identity.dirty === true ? ' (built from a tree with uncommitted changes)' : ''} · ${identity.builtAt}`);

/**
 * The runner ships inside the bundle, and this is the assertion that stops a dmg which cannot start
 * a run from being handed to anybody. Checked as a file the packaged application would launch, from
 * the packaged resources rather than the checkout, because the two are different trees.
 */
for (const script of ['sim/rollout.py', 'sim/train.py', 'sim/mujoco_worker.py', 'sim/load.py']) {
  const packed = await stat(path.join(root, 'dist/Kepler.app/Contents/Resources/app', script)).catch(() => null);
  if (packed === null || !packed.isFile()) {
    console.error(
      `release: the bundle is missing ${script}, so a packaged Kepler cannot start a run. dist/Kepler.app/Contents/Resources/app/${script} is where it should be.`,
    );
    process.exit(1);
  }
  console.log(`release: ${script} is in the bundle (${packed.size} bytes)`);
}


/**
 * The four-domain matrix travels with the checkout as evidence, and a release must not be built
 * while a positive fails or a negative passes. It is read before the app is launched because a
 * broken predicate is cheaper to find here than in a demo.
 */
const robotsFile = path.join(root, 'docs', 'robots.json');
try {
  const robots = JSON.parse(await readFile(robotsFile, 'utf8'));
  const wrong = Array.isArray(robots.results)
    ? robots.results.filter((result) => (result.negative === true ? result.passed === true : result.passed !== true))
    : null;
  if (wrong === null) {
    console.error('release: docs/robots.json has no results array');
    process.exit(1);
  }
  if (wrong.length > 0) {
    console.error(`release: ${wrong.length} domain result(s) are the wrong way round: ${wrong.map((result) => result.id).join(', ')}`);
    process.exit(1);
  }
  console.log(`release: robots.json ${robots.results.length} results, every positive passing and every negative failing`);
} catch (error) {
  console.error(`release: docs/robots.json cannot be read: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

/** The lie corpus is a release gate in the same way the domain matrix is: a miss or a false positive
 * means the checks are decoration. */
const liesFile = path.join(root, 'docs', 'lies.json');
try {
  const lies = JSON.parse(await readFile(liesFile, 'utf8'));
  if (!Array.isArray(lies.missed) || !Array.isArray(lies.falsePositives)) {
    console.error('release: docs/lies.json has no missed/falsePositives arrays');
    process.exit(1);
  }
  if (lies.missed.length > 0 || lies.falsePositives.length > 0) {
    console.error(`release: the lie corpus has ${lies.missed.length} miss(es) and ${lies.falsePositives.length} false positive(s)`);
    process.exit(1);
  }
  console.log(`release: lies.json ${lies.caught} of ${lies.cases} caught, 0 false positives`);
} catch (error) {
  console.error(`release: docs/lies.json cannot be read: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

/** The fairness bench is the second release gate: an impostor the gate stops refusing is a number
 * that can be quoted without being a comparison. */
const abFile = path.join(root, 'docs', 'ab.json');
try {
  const ab = JSON.parse(await readFile(abFile, 'utf8'));
  if (ab.honestEligible !== true || typeof ab.refused !== 'number' || ab.refused !== ab.cases) {
    console.error(`release: fairness bench honest=${String(ab.honestEligible)}, refused ${String(ab.refused)} of ${String(ab.cases)}`);
    process.exit(1);
  }
  console.log(`release: ab.json ${ab.refused} of ${ab.cases} impostors refused, honest pair eligible`);
} catch (error) {
  console.error(`release: docs/ab.json cannot be read: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
const clean = await mkdtemp(path.join(tmpdir(), 'kepler-release-'));
const reportFile = path.join(clean, 'smoke.jsonl');

try {
  /**
   * The harness that runs this check may itself be an Electron process with
   * `ELECTRON_RUN_AS_NODE=1` in its environment. Inheriting it turns the packaged app into a Node
   * script: it never opens a window, writes no report and is killed at the budget. The override is
   * the harness's, not the app's, so it is removed here and nowhere else.
   */
  const smokeEnv = { ...process.env };
  delete smokeEnv['ELECTRON_RUN_AS_NODE'];
  const { stdout } = await run(binary, [], {
    cwd: clean,
    env: {
      ...smokeEnv,
      KEPLER_SMOKE: '1',
      KEPLER_SMOKE_OUT: reportFile,
      KEPLER_AI: 'off',
      ELECTRON_DISABLE_SECURITY_WARNINGS: '1',
    },
    timeout: budgetMs,
  });

  /**
   * The report is read from the file the app wrote, with stdout as a fallback, because a
   * packaged macOS app's stdout is not a channel anything should depend on.
   */
  const written = await readFile(reportFile, 'utf8').catch(() => '');
  const stages = written
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line));
  const loaded = stages.find((stage) => stage.stage === 'loaded');
  const failed = stages.find((stage) => stage.stage === 'load-failed');

  if (failed) {
    console.error(`release: the window failed to load: ${failed.description} (${failed.code})`);
    process.exit(1);
  }

  const parsed =
    loaded ??
    JSON.parse(stdout.split('\n').find((line) => line.startsWith('kepler-smoke: '))?.slice('kepler-smoke: '.length) ?? 'null');

  if (parsed === null || parsed === undefined) {
    console.error(`release: the packaged application wrote no report. stages seen: ${stages.map((s) => s.stage).join(', ') || 'none'}`);
    process.exit(1);
  }
  const failures = [];
  if (parsed.windowReadyMs > budgetMs) failures.push(`window ready in ${parsed.windowReadyMs} ms`);
  if (parsed.sqlite !== true) failures.push(`the database module did not open: ${parsed.sqliteError}`);

  console.log(
    `release: packaged app opened in ${parsed.windowReadyMs} ms · database ${parsed.sqlite ? 'opens' : 'failed'}`,
  );
  if (failures.length > 0) {
    console.error(`release: ${failures.join('; ')}`);
    process.exit(1);
  }
} finally {
  await rm(clean, { recursive: true, force: true });
}