#!/usr/bin/env node
/**
 * One GPU submission with a fit in it: the loop's other half, on somebody else's machine.
 *
 * The kernel generates its own takes with the same `sim/rollout.py` the application runs, then fits
 * a small policy on them with `sim/train.py`, then hands back a checkpoint. Both scripts travel as
 * source, so nothing here is a second implementation of the protocol.
 *
 * It sends one submission, asks about it every fifteen seconds, and stops on a stall: a status that
 * has not changed in twenty polls is a finding, not patience. A failure is quoted and exits.
 */
import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';

const root = process.cwd();
const credential = JSON.parse(await readFile(path.join(homedir(), '.kaggle', 'kaggle.json'), 'utf8'));
const auth = { authorization: `Bearer ${credential.key}` };
const secret = credential.key;
const redacted = (text) => String(text).split(secret).join('[redacted]');

const slug = process.env.KEPLER_KAGGLE_SLUG ?? `${credential.username}/kepler-fit-wire-test`;
const episodes = Number(process.env.KEPLER_KAGGLE_EPISODES ?? '6');
const epochs = Number(process.env.KEPLER_KAGGLE_EPOCHS ?? '120');

const runner = await readFile(path.join(root, 'sim/rollout.py'), 'utf8');
const trainer = await readFile(path.join(root, 'sim/train.py'), 'utf8');

const kernel = [
  'import subprocess, sys, pathlib',
  'subprocess.run([sys.executable, "-m", "pip", "install", "-q", "gymnasium==1.0.0", "numpy<2", "gym-pusht==0.1.8"], check=True)',
  `pathlib.Path("rollout.py").write_text(${JSON.stringify(runner)})`,
  `pathlib.Path("train.py").write_text(${JSON.stringify(trainer)})`,
  `roll = subprocess.run([sys.executable, "rollout.py", "--episodes", "${episodes}", "--seed", "1000", "--policy", "expert", "--out", "."])`,
  'if roll.returncode != 0: raise SystemExit(roll.returncode)',
  `raise SystemExit(subprocess.run([sys.executable, "train.py", "--takes", ".", "--epochs", "${epochs}", "--out", "checkpoint.json"]).returncode)`,
].join('\n');

const api = async (pathname, init = {}) => {
  const answer = await fetch(`https://www.kaggle.com/api/v1${pathname}`, {
    ...init,
    headers: { ...init.headers, ...auth, 'content-type': 'application/json' },
  });
  return { status: answer.status, text: redacted(await answer.text()) };
};

const folder = await mkdtemp(path.join(tmpdir(), 'kepler-kaggle-fit-'));
const pushed = await api('/kernels/push', {
  method: 'POST',
  body: JSON.stringify({
    slug,
    newTitle: 'Kepler fit wire test',
    text: kernel,
    language: 'python',
    kernelType: 'script',
    isPrivate: true,
    enableGpu: true,
    enableInternet: true,
    datasetDataSources: [],
  }),
});
const receipt = JSON.parse(pushed.text);
console.log(`kaggle: push ${pushed.status} hasError=${receipt.hasError} ${String(receipt.error ?? '').slice(0, 120)}`);
if (pushed.status !== 200 || receipt.hasError === true) process.exit(1);

const [owner, name] = slug.split('/');
const query = `userName=${encodeURIComponent(owner)}&kernelSlug=${encodeURIComponent(name)}`;
let word = '';
let same = 0;
let previous = '';
for (let attempt = 0; attempt < 80; attempt += 1) {
  const status = await api(`/kernels/status?${query}`);
  if (status.status !== 200) {
    console.log(`kaggle: status ${status.status} ${status.text.slice(0, 200)}`);
    process.exit(1);
  }
  word = String(JSON.parse(status.text).status ?? '');
  same = status.text === previous ? same + 1 : 0;
  previous = status.text;
  console.log(`kaggle: status ${word}${attempt === 0 ? ` (raw: ${status.text.slice(0, 120)})` : ''}`);
  if (word === 'complete') break;
  if (word !== 'queued' && word !== 'running') {
    console.log(`kaggle: unhandled status ${word}: ${status.text.slice(0, 300)}`);
    process.exit(1);
  }
  if (same >= 20) {
    console.log(`kaggle: the same answer ${same + 1} times is a stall, not a slow job; stopping`);
    process.exit(1);
  }
  await new Promise((resolve) => setTimeout(resolve, 15_000));
}
if (word !== 'complete') {
  console.log('kaggle: never reached complete');
  process.exit(1);
}

const output = await api(`/kernels/output?${query}`);
if (output.status !== 200) {
  console.log(`kaggle: output ${output.status} ${output.text.slice(0, 300)}`);
  process.exit(1);
}
const parsed = JSON.parse(output.text);
const log = Array.isArray(parsed.log) ? parsed.log.map((entry) => entry.data ?? '').join('') : '';
await writeFile(path.join(folder, 'kernel-log.txt'), redacted(log), 'utf8');
for (const line of log.split('\n')) if (line.startsWith('{"kind"')) console.log(`kaggle: job line ${redacted(line).slice(0, 200)}`);

let checkpoint = null;
for (const file of parsed.files ?? []) {
  const url = file.url ?? file.urlNullable;
  if (typeof url !== 'string') continue;
  const answer = await fetch(url);
  const text = redacted(await answer.text());
  const guess = decodeURIComponent(url.split('/').pop() ?? '');
  if (guess === 'checkpoint.json') {
    checkpoint = JSON.parse(text);
    await writeFile(path.join(folder, 'checkpoint.json'), text, 'utf8');
  } else if (/^episode-\d+\.json$/.test(guess)) {
    await writeFile(path.join(folder, guess), text, 'utf8');
  }
}

if (checkpoint === null) {
  console.log('kaggle: no checkpoint in the output');
  process.exit(1);
}
const history = checkpoint.history ?? [];
console.log(`kaggle: checkpoint from ${checkpoint.backend} on ${checkpoint.device}, scale ${checkpoint.scale}`);
console.log(`kaggle: ${checkpoint.samples} train / ${checkpoint.validationSamples} validation samples, first loss ${history[0]?.loss} → last ${history.at(-1)?.loss}`);

const written = [];
for (const entry of await readdir(folder)) written.push(await readFile(path.join(folder, entry), 'utf8'));
const leaked = written.filter((text) => text.includes(secret)).length;
console.log(`kaggle: grep of everything this run wrote: ${written.length} files, ${leaked} containing the token`);
console.log(`kaggle: artefacts in ${folder}`);
