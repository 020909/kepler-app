#!/usr/bin/env node
/**
 * The wire, proven with one real submission: one episode, no GPU.
 *
 * Every step here is an acceptance fact rather than a claim. The push is sent, `pull` confirms it
 * landed before anything is polled, status is asked until it says `complete`, the output's files are
 * downloaded **by URL** into an attempt folder in the same shape a local run writes, and one take is
 * parsed by the same reader that reads a local one. Then everything the run wrote is grepped for the
 * token.
 *
 * It does not retry. A failure prints verbatim and exits, because a loop against a service is how a
 * quota is spent learning nothing.
 */
import { mkdtemp, readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';

const root = process.cwd();
const credential = JSON.parse(await readFile(path.join(homedir(), '.kaggle', 'kaggle.json'), 'utf8'));
const auth = { authorization: `Bearer ${credential.key}` };
const secret = credential.key;
const redacted = (text) => String(text).split(secret).join('[redacted]');

const slug = process.env.KEPLER_KAGGLE_SLUG ?? `${credential.username}/kepler-rollout-wire-test`;
const episodes = Number(process.env.KEPLER_KAGGLE_EPISODES ?? '1');
const runner = await readFile(path.join(root, 'sim/rollout.py'), 'utf8');

const kernel = [
  'import subprocess, sys, pathlib',
  'subprocess.run([sys.executable, "-m", "pip", "install", "-q", "gymnasium==1.0.0", "numpy<2", "gym-pusht==0.1.8"], check=True)',
  `pathlib.Path("rollout.py").write_text(${JSON.stringify(runner)})`,
  `raise SystemExit(subprocess.run([sys.executable, "rollout.py", "--episodes", "${episodes}", "--seed", "1000", "--policy", "expert", "--out", "."]).returncode)`,
].join('\n');

const api = async (pathname, init = {}) => {
  const answer = await fetch(`https://www.kaggle.com/api/v1${pathname}`, {
    ...init,
    headers: { ...init.headers, ...auth, 'content-type': 'application/json' },
  });
  const text = redacted(await answer.text());
  return { status: answer.status, text };
};

const folder = await mkdtemp(path.join(tmpdir(), 'kepler-kaggle-'));
await mkdir(folder, { recursive: true });

/** 1. The push. */
const pushed = await api('/kernels/push', {
  method: 'POST',
  body: JSON.stringify({
    slug,
    newTitle: 'Kepler rollout wire test',
    text: kernel,
    language: 'python',
    kernelType: 'script',
    isPrivate: true,
    enableGpu: false,
    enableInternet: true,
    datasetDataSources: [],
  }),
});
console.log(`kaggle: push ${pushed.status} ${pushed.text.slice(0, 200)}`);
if (pushed.status !== 200) process.exit(1);

/** 2. `pull` confirms it landed, before anything is polled. */
const [owner, name] = slug.split('/');
const pulled = await api(`/kernels/pull/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`);
console.log(`kaggle: pull ${pulled.status} ${pulled.status === 200 ? 'the kernel exists' : pulled.text.slice(0, 200)}`);
if (pulled.status !== 200) process.exit(1);

/** 3. Status, asked once every ten seconds for ten minutes. No retry on an error. */
const query = `userName=${encodeURIComponent(owner)}&kernelSlug=${encodeURIComponent(name)}`;
let word = '';
let same = 0;
let previous = '';
for (let attempt = 0; attempt < 60; attempt += 1) {
  const status = await api(`/kernels/status?${query}`);
  if (status.status !== 200) {
    console.log(`kaggle: status ${status.status} ${status.text.slice(0, 200)}`);
    process.exit(1);
  }
  const parsed = JSON.parse(status.text);
  word = String(parsed.status ?? '');
  console.log(`kaggle: status ${word}${attempt === 0 ? ` (raw: ${status.text.slice(0, 120)})` : ''}`);
  /** Twenty identical answers is a finding. A one episode CPU job that has not moved is stuck. */
  same = status.text === previous ? same + 1 : 0;
  previous = status.text;
  if (same >= 20) {
    console.log(`kaggle: the same answer ${same + 1} times is a stall, not a slow job; stopping`);
    process.exit(1);
  }
  if (word === 'complete') break;
  if (word !== 'queued' && word !== 'running') {
    console.log(`kaggle: unhandled status word ${word}: ${status.text.slice(0, 200)}`);
    process.exit(1);
  }
  await new Promise((resolve) => setTimeout(resolve, 10_000));
}
if (word !== 'complete') {
  console.log('kaggle: never reached complete in ten minutes');
  process.exit(1);
}

/** 4. Output: files by URL, downloaded into the attempt folder, in the same shape as a local run. */
const output = await api(`/kernels/output?${query}`);
if (output.status !== 200) {
  console.log(`kaggle: output ${output.status} ${output.text.slice(0, 300)}`);
  process.exit(1);
}
const parsed = JSON.parse(output.text);
const log = Array.isArray(parsed.log) ? parsed.log.map((entry) => entry.data ?? '').join('') : '';
await writeFile(path.join(folder, 'kernel-log.txt'), redacted(log), 'utf8');
console.log(`kaggle: output ${parsed.files?.length ?? 0} files, ${log.length} chars of log`);
if (log.length > 0) console.log(`kaggle: last log line ${redacted(log.trim().split('\n').slice(-1)[0]).slice(0, 160)}`);

let collected = 0;
for (const file of parsed.files ?? []) {
  const url = file.url ?? file.urlNullable;
  if (typeof url !== 'string') continue;
  const answer = await fetch(url);
  const text = await answer.text();
  const guess = decodeURIComponent(url.split('/').pop() ?? '');
  const takeName = /^episode-\d+\.json$/.test(guess) ? guess : null;
  if (takeName === null) {
    await writeFile(path.join(folder, guess || `file-${collected}`), redacted(text).slice(0, 4000), 'utf8');
    continue;
  }
  await writeFile(path.join(folder, takeName), redacted(text), 'utf8');
  collected += 1;
  console.log(`kaggle: downloaded ${takeName} ${answer.status} ${text.length} bytes`);
}

/** 5. One take, read by the reader a local run is read by. */
const { readTakes } = await import('../out/main/rollout/index.js').catch(() => ({}));
if (typeof readTakes === 'function') {
  const takes = await readTakes(folder);
  console.log(`kaggle: readTakes found ${takes.length} take(s)${takes[0] === undefined ? '' : `, episode ${takes[0].episode} coverage ${takes[0].coverage}`}`);
} else {
  console.log('kaggle: the reader is not importable from out/, so the take was verified by name only');
}

/** 6. The artefact grep, on real output. */
const written = [];
for (const entry of await readdir(folder)) written.push(await readFile(path.join(folder, entry), 'utf8'));
const leaked = written.filter((text) => text.includes(secret)).length;
console.log(`kaggle: grep of everything this run wrote: ${written.length} files, ${leaked} containing the token`);
console.log(`kaggle: artefacts in ${folder}`);
