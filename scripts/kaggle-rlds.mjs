#!/usr/bin/env node
/**
 * The RLDS rung, on free compute: one Kaggle kernel that reads a real DROID shard and writes a
 * LeRobot v3 table, the format the application already opens.
 *
 * This runs on Kaggle and not on the laptop for two reasons the spec gives: `tensorflow` has no
 * macOS x86_64 wheel in the versions this build can install, and the RLDS shard plus its dependencies
 * are not something to install on a machine somebody is using.
 *
 * It downloads the first shard of `droid_100` (27 MB of a 2.2 GB corpus) with its two descriptor files
 * straight from the public OXE bucket, trims the descriptor to that one shard so the builder reads
 * what is actually there, runs `scripts/rlds-convert.py` as source, and leaves the converted dataset
 * in the kernel's working folder — which the driver then downloads and reports.
 *
 * Nothing here is a second implementation of the conversion: the kernel writes the same file this
 * repository carries, so what ran is what is reviewed.
 */
import { mkdtemp, readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';

const root = process.cwd();
const credential = JSON.parse(await readFile(path.join(homedir(), '.kaggle', 'kaggle.json'), 'utf8'));
const auth = { authorization: `Bearer ${credential.key}` };
const secret = credential.key;
const redacted = (text) => String(text).split(secret).join('[redacted]');

const slug = process.env.KEPLER_RLDS_SLUG ?? `${credential.username}/kepler-rlds-rung`;
const out = process.env.KEPLER_RLDS_OUT ?? path.join(homedir(), '.capy', 'work', 'kepler-rlds');

const converter = await readFile(path.join(root, 'scripts/rlds-convert.py'), 'utf8');

const kernel = [
  'import json, os, subprocess, sys, urllib.request',
  'BUCKET = "https://storage.googleapis.com/gresearch/robotics/droid_100/1.0.0"',
  'SHARD = "r2d2_faceblur-train.tfrecord-00000-of-00031"',
  'os.makedirs("shard", exist_ok=True)',
  'for name in ("dataset_info.json", "features.json", SHARD):',
  '    target = os.path.join("shard", name)',
  '    if not os.path.exists(target):',
  '        urllib.request.urlretrieve(f"{BUCKET}/{name}", target)',
  '    print(f"downloaded {name} {os.path.getsize(target)} bytes", flush=True)',
  '# The builder reads the shards its descriptor names. This kernel has one of thirty-one, so the',
  '# descriptor is trimmed to what is on disk rather than left describing files that are not here.',
  'info = json.load(open("shard/dataset_info.json"))',
  'split = info["splits"][0]',
  'split["shardLengths"] = [split["shardLengths"][0]]',
  'split["numBytes"] = str(os.path.getsize(os.path.join("shard", SHARD)))',
  'json.dump(info, open("shard/dataset_info.json", "w"), indent=2)',
  '# The builder derives the shard name from the count, so one shard is named of-00001 on disk.',
  'os.rename(os.path.join("shard", SHARD), "shard/r2d2_faceblur-train.tfrecord-00000-of-00001")',
  'subprocess.run([sys.executable, "-m", "pip", "install", "-q", "tensorflow-cpu", "tensorflow_datasets", "pyarrow", "imageio", "imageio-ffmpeg"], check=True)',
  `open("rlds-convert.py", "w").write(${JSON.stringify(converter)})`,
  'run = subprocess.run([sys.executable, "rlds-convert.py", "--input", "shard", "--out", "lerobot", "--limit", "3"])',
  'if run.returncode != 0: raise SystemExit(run.returncode)',
  '# Kaggle flattens nested output files, so the dataset leaves as one archive rather than as three',
  '# files named file-000.parquet that overwrite each other.',
  'import shutil',
  'shutil.make_archive("lerobot_v3", "zip", "lerobot")',
  'print("ARCHIVE", os.path.getsize("lerobot_v3.zip"), flush=True)',
  'print("CONVERTED", flush=True)',
].join('\n');

const api = async (pathname, init = {}) => {
  const answer = await fetch(`https://www.kaggle.com/api/v1${pathname}`, {
    ...init,
    headers: { ...init.headers, ...auth, 'content-type': 'application/json' },
  });
  return { status: answer.status, text: redacted(await answer.text()) };
};

const pushed = await api('/kernels/push', {
  method: 'POST',
  body: JSON.stringify({
    slug,
    newTitle: 'Kepler RLDS rung',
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
const receipt = JSON.parse(pushed.text);
if (receipt.hasError === true) {
  console.log(`kaggle: push refused: ${String(receipt.error ?? '').slice(0, 400)}`);
  process.exit(1);
}

const [owner, name] = slug.split('/');
const query = `userName=${encodeURIComponent(owner)}&kernelSlug=${encodeURIComponent(name)}`;
let word = '';
let same = 0;
let previous = '';
for (let attempt = 0; attempt < 120; attempt += 1) {
  const status = await api(`/kernels/status?${query}`);
  if (status.status !== 200) {
    console.log(`kaggle: status ${status.status} ${status.text.slice(0, 200)}`);
    process.exit(1);
  }
  word = String(JSON.parse(status.text).status ?? '');
  same = status.text === previous ? same + 1 : 0;
  previous = status.text;
  console.log(`kaggle: status ${word}`);
  if (word === 'complete') break;
  if (word !== 'queued' && word !== 'running') {
    /** A failed kernel still has a log, and the log is the finding. Read it before giving up. */
    console.log(`kaggle: status ${word}: ${status.text.slice(0, 300)}`);
    break;
  }
  /** A status that has not changed in twenty polls is a finding, not patience. */
  if (same >= 20) {
    console.log(`kaggle: the same answer ${same + 1} times is a stall, not a slow job; stopping`);
    process.exit(1);
  }
  await new Promise((resolve) => setTimeout(resolve, 15_000));
}
const output = await api(`/kernels/output?${query}`);
if (output.status !== 200) {
  console.log(`kaggle: output ${output.status} ${output.text.slice(0, 300)}`);
  process.exit(1);
}
const parsed = JSON.parse(output.text);
const entries = parsed.log ?? parsed.logNullable ?? [];
const log = Array.isArray(entries)
  ? entries.map((entry) => entry.data ?? '').join('')
  : typeof entries === 'string'
    ? entries
    : '';
if (word !== 'complete') {
  const tail = log.split('\n').filter((line) => line.trim() !== '').slice(-40);
  for (const line of tail) console.log(`kaggle: ${redacted(line).slice(0, 300)}`);
  await mkdir(out, { recursive: true });
  await writeFile(path.join(out, 'kernel-log.txt'), redacted(log), 'utf8');
  console.log(`kaggle: the kernel finished as ${word}; log saved to ${out}/kernel-log.txt`);
  process.exit(1);
}
await mkdir(out, { recursive: true });
await writeFile(path.join(out, 'kernel-log.txt'), redacted(log), 'utf8');
for (const line of log.split('\n')) {
  if (line.trim() === '') continue;
  if (/^\{|downloaded|CONVERTED|Error|error|Traceback|episodes|frames|holes/.test(line.trim())) console.log(`kaggle: ${line.slice(0, 240)}`);
}

/** Every file the kernel left behind, downloaded under the same relative path. */
let saved = 0;
for (const file of parsed.files ?? []) {
  const url = file.url ?? file.urlNullable;
  if (typeof url !== 'string') continue;
  const guess = decodeURIComponent(url.split('/').pop() ?? '');
  const answer = await fetch(url);
  if (!answer.ok) continue;
  const buffer = Buffer.from(await answer.arrayBuffer());
  await writeFile(path.join(out, guess), buffer);
  saved += 1;
}
const written = await readdir(out);
console.log(`kaggle: saved ${saved} output files to ${out}: ${written.join(', ').slice(0, 400)}`);
const leaked = (await Promise.all(written.map((entry) => readFile(path.join(out, entry), 'utf8').catch(() => '')))).filter((text) => text.includes(secret)).length;
console.log(`kaggle: grep of everything this run wrote: ${written.length} files, ${leaked} containing the token`);
if (/CONVERTED/.test(log)) console.log('kaggle: the conversion reported success');
else console.log('kaggle: the conversion did not report success; the log above says where it stopped');
