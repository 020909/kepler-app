#!/usr/bin/env node
/**
 * The packaged crash drill: a real throw in the app's main process leaves a readable file.
 *
 * It launches the app from `dist/Kepler.app` with a throwaway profile, waits for the exit, and reads
 * the crash directory. `ELECTRON_RUN_AS_NODE` is removed because a harness may set it; inheriting it
 * turns the app into a Node script that never reaches the handler.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const binary = path.join(root, 'dist/Kepler.app/Contents/MacOS/Kepler');
const profile = mkdtempSync(path.join(tmpdir(), 'kepler-crash-drill-'));
const env = { ...process.env, KEPLER_CRASH_DRILL: '1', KEPLER_PROFILE: profile, KEPLER_AI: 'off' };
delete env.ELECTRON_RUN_AS_NODE;

const child = spawn(binary, [], { env, stdio: 'ignore' });
const exit = await Promise.race([
  new Promise((resolve) => child.once('exit', (code, signal) => resolve({ code, signal }))),
  new Promise((resolve) => setTimeout(() => { child.kill('SIGTERM'); resolve({ code: null, signal: 'timeout' }); }, 15_000)),
]);

let files = [];
try { files = readdirSync(path.join(profile, 'crashes')).filter((file) => file.endsWith('.txt')); } catch { files = []; }
const text = files.map((file) => readFileSync(path.join(profile, 'crashes', file), 'utf8')).join('\n');
const ok = files.length > 0 && text.includes('crash drill from the packaged app') && text.includes('kind main');
console.log(`crash-drill: exit ${JSON.stringify(exit)} · ${files.length} file(s)`);
console.log(ok ? 'crash-drill: the packaged main crash left a redacted report' : `crash-drill: FAILED\n${text}`);
if (ok) rmSync(profile, { recursive: true, force: true });
process.exit(ok ? 0 : 1);