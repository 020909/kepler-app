#!/usr/bin/env node
/**
 * The Linux build, checked on a machine that installed it: run under xvfb by the linux workflow.
 *
 *   node scripts/linux-check.mjs <kepler binary> [--physics]
 *
 * 1. Smoke: the window loads and the database module opens.
 * 2. First run: the page draws its stations, and a fresh profile opens on the Terms screen.
 * 3. With --physics: builds the MuJoCo environment from the system Python and runs one episode,
 *    the path a robotics team's Ubuntu machine takes on its first physics run.
 */
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const binary = process.argv[2] === undefined ? undefined : path.resolve(process.argv[2]);
if (binary === undefined) throw new Error('usage: linux-check.mjs <kepler binary> [--physics]');
const physics = process.argv.includes('--physics');
const failures = [];

async function launch(env, timeout) {
  const profile = await mkdtemp(path.join(tmpdir(), 'kepler-linux-check-'));
  const base = { ...process.env };
  delete base['ELECTRON_RUN_AS_NODE'];
  try {
    const result = await run(binary, [], {
      cwd: profile,
      timeout,
      maxBuffer: 64 * 1024 * 1024,
      env: { ...base, KEPLER_PROFILE: path.join(profile, 'profile'), KEPLER_AI: 'off', ELECTRON_DISABLE_SECURITY_WARNINGS: '1', ...env(profile) },
    }).catch((error) => ({ stdout: String(error.stdout ?? ''), stderr: String(error.stderr ?? ''), failed: error.message }));
    return { ...result, profile };
  } finally {
    // The profile goes after the caller has read what it needs from the result.
    setTimeout(() => void rm(profile, { recursive: true, force: true }), 0);
  }
}

const line = (stdout, prefix) => {
  const found = stdout.split('\n').find((l) => l.startsWith(prefix));
  return found === undefined ? null : JSON.parse(found.slice(prefix.length));
};

// 1. Smoke.
{
  const result = await launch((dir) => ({ KEPLER_SMOKE: '1', KEPLER_SMOKE_OUT: path.join(dir, 'smoke.jsonl') }), 120_000);
  const written = await readFile(path.join(result.profile, 'smoke.jsonl'), 'utf8').catch(() => '');
  const stages = written.split('\n').filter((l) => l.trim() !== '').map((l) => JSON.parse(l));
  const loaded = stages.find((s) => s.stage === 'loaded') ?? line(result.stdout, 'kepler-smoke: ');
  if (loaded === null || loaded === undefined) {
    failures.push(`smoke: no report (${result.failed ?? 'exited'}); stderr tail: ${result.stderr.split('\n').slice(-6).join(' | ')}`);
  } else {
    console.log(`linux-check: smoke · window ready in ${loaded.windowReadyMs} ms · database ${loaded.sqlite ? 'opens' : `failed: ${loaded.sqliteError}`}`);
    if (loaded.sqlite !== true) failures.push('smoke: the database module did not open');
  }
}

// 2. First run.
{
  const result = await launch(() => ({ KEPLER_FIRST_RUN: '1' }), 120_000);
  const report = line(result.stdout, 'kepler-first-run: ');
  if (report === null) {
    failures.push(`first run: no report (${result.failed ?? 'exited'}); stderr tail: ${result.stderr.split('\n').slice(-6).join(' | ')}`);
  } else {
    console.log(`linux-check: first run · ${JSON.stringify({ terms: report.terms, readyMs: report.readyMs, adopt: report.adopt, stations: report.stations })}`);
    if (report.terms !== '2026-12-08') failures.push(`first run: the Terms screen did not open (terms=${String(report.terms)})`);
    if (!Array.isArray(report.stations) || report.stations.length === 0) failures.push('first run: no stations drawn');
  }
}

// 3. Physics from the system Python.
if (physics) {
  const result = await launch(() => ({ KEPLER_ENVIRONMENT: '1', KEPLER_ROLLOUT_EPISODES: '1' }), 1_500_000);
  const report = line(result.stdout, 'kepler-environment: ');
  if (report === null) {
    const said = `${result.stdout}\n${result.stderr}`.split('\n').filter((l) => /kepler-environment|interpreter|python/i.test(l)).slice(-6).join(' | ');
    failures.push(`physics: no report (${result.failed ?? 'exited'}); ${said}`);
  } else {
    console.log(`linux-check: physics · ${JSON.stringify({ base: report.base, baseVersion: report.baseVersion, built: report.builtFromNothing, state: report.state, exitCode: report.exitCode, takes: report.takes, buildMs: report.buildMs, runMs: report.runMs })}`);
    if (report.exitCode !== 0 || report.takes < 1) failures.push(`physics: state ${String(report.state)}, exit ${String(report.exitCode)}, ${String(report.takes)} takes; steps: ${(report.stepTexts ?? []).slice(-5).join(' | ')}`);
  }
}

if (failures.length > 0) {
  for (const failure of failures) console.error(`linux-check: FAIL ${failure}`);
  process.exit(1);
}
console.log('linux-check: all checks passed');
