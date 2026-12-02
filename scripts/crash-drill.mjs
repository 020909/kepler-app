#!/usr/bin/env node
/**
 * The packaged crash drill: a real throw in the app's main process leaves a readable file.
 *
 * It launches the app from `dist/Kepler.app` with a throwaway profile, waits for the exit, and reads
 * the crash directory. `ELECTRON_RUN_AS_NODE` is removed because a harness may set it; inheriting it
 * turns the app into a Node script that never reaches the handler.
 */
import { spawn } from 'node:child_process';
import { closeSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const binary = path.join(root, 'dist/Kepler.app/Contents/MacOS/Kepler');
const profile = mkdtempSync(path.join(tmpdir(), 'kepler-crash-drill-'));
const env = { ...process.env, KEPLER_CRASH_DRILL: '1', KEPLER_PROFILE: profile, KEPLER_AI: 'off' };
delete env.ELECTRON_RUN_AS_NODE;

/**
 * The budget, and why it is not fifteen seconds.
 *
 * The packaged app boots in about a second on an idle laptop and opens in 842 ms in
 * `release-check`; under a load average of 40 on eight cores — this machine shares itself with four
 * other build lanes — it took longer than fifteen seconds and this drill reported `timeout · 0
 * file(s)`, which reads as a crash handler that does not work rather than as a laptop that was busy.
 * Sixty seconds is generous for a boot and still bounded, and the child's own stderr is kept so a
 * timeout says what the app said on its way through.
 */
const BUDGET_MS = 60_000;
const logFile = path.join(profile, 'drill.log');
const out = openSync(logFile, 'w');
const child = spawn(binary, [], { env, stdio: ['ignore', out, out] });
const exit = await Promise.race([
  new Promise((resolve) => child.once('exit', (code, signal) => resolve({ code, signal }))),
  new Promise((resolve) => setTimeout(() => { child.kill('SIGTERM'); resolve({ code: null, signal: 'timeout' }); }, BUDGET_MS)),
]);
closeSync(out);

let files = [];
try { files = readdirSync(path.join(profile, 'crashes')).filter((file) => file.endsWith('.txt')); } catch { files = []; }
const text = files.map((file) => readFileSync(path.join(profile, 'crashes', file), 'utf8')).join('\n');
const ok = files.length > 0 && text.includes('crash drill from the packaged app') && text.includes('kind main');
console.log(`crash-drill: exit ${JSON.stringify(exit)} · ${files.length} file(s)`);
const said = readFileSync(logFile, 'utf8').trim();
console.log(ok ? 'crash-drill: the packaged main crash left a redacted report' : `crash-drill: FAILED\n${text}\nthe app said: ${said === '' ? '(nothing)' : said.slice(-800)}`);
if (ok) rmSync(profile, { recursive: true, force: true });
process.exit(ok ? 0 : 1);