/**
 * K31 Task 1.0: push the LeRobot probe kernel to Kaggle, wait for it, and bring every file home.
 *
 *   node --experimental-strip-types scripts/probes/lerobot-probe.mjs --check   # quota and credential only
 *   node --experimental-strip-types scripts/probes/lerobot-probe.mjs --go <out-folder>
 *
 * The job goes through Kepler's own launcher and attempt book (the app's attempts.db), so the GPU
 * hours it holds are counted in the same week the app counts. The Kaggle key is read the way the app
 * reads it and is never printed.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { AttemptBook } from '../../src/main/attempts/index.ts';
import { readQuota } from '../../src/main/quota/index.ts';
import { RemoteLauncher } from '../../src/main/remote/index.ts';
import { KaggleDriver, readKaggleCredential } from '../../src/main/remote/kaggle.ts';
import { formatHours } from '../../src/shared/quota.ts';

const here = path.dirname(new URL(import.meta.url).pathname);
const BOOK = path.join(homedir(), 'Library', 'Application Support', 'kepler', 'attempts.db');
const ESTIMATE_HOURS = 1.5;

const mode = process.argv[2];
const book = new AttemptBook({ file: BOOK });
const quota = readQuota(book);
console.log(
  `Kepler's count: ${formatHours(quota.spentHours)} of ${quota.hoursPerWeek} h used this week, ${formatHours(quota.remainingHours)} h left, resets ${quota.resetsAt}. This probe: about ${ESTIMATE_HOURS} h.`,
);
const credential = await readKaggleCredential();
console.log(`Kaggle credential found for ${credential.username}.`);
if (mode !== '--go') process.exit(0);

if (quota.remainingHours < ESTIMATE_HOURS) {
  console.error(`Refused: ${formatHours(quota.remainingHours)} h left by Kepler's count, the probe needs about ${ESTIMATE_HOURS} h.`);
  process.exit(2);
}
const out = path.resolve(process.argv[3] ?? '');
if (process.argv[3] === undefined) {
  console.error('Name the folder the results land in.');
  process.exit(2);
}
await mkdir(out, { recursive: true });

const slug = `${credential.username}/kepler-k31-lerobot-probe`;
const kernelText = await readFile(path.join(here, 'lerobot_probe_kernel.py'), 'utf8');
const driver = new KaggleDriver({
  slug,
  runner: '',
  kernelText,
  gpu: true,
  title: 'kepler-k31-lerobot-probe',
  credential: async () => credential,
});
const launcher = new RemoteLauncher({ book, driver, secrets: await driver.secrets() });
const attemptId = `k31-lerobot-probe-${Date.now()}`;
const configFile = path.join(out, 'probe.json');
await writeFile(configFile, `${JSON.stringify({ slug, pin: '0.7.0', estimateHours: ESTIMATE_HOURS }, null, 2)}\n`);

let record = await launcher.submit(
  attemptId,
  { env: 'lerobot/probe', episodes: 0, seed: 1000, policy: 'probe', gpu: true, params: {} },
  out,
  configFile,
);
console.log(`${new Date().toISOString()} submitted: ${launcher.view(attemptId).note}`);

const started = Date.now();
for (;;) {
  await new Promise((resolve) => setTimeout(resolve, 90_000));
  record = await launcher.poll(attemptId);
  const view = launcher.view(attemptId);
  const minutes = ((Date.now() - started) / 60000).toFixed(0);
  console.log(`${new Date().toISOString()} ${view.state} after ${minutes} min: ${view.note}`);
  if (view.state === 'complete' || view.state === 'failed' || view.state === 'lost') break;
}

/** Every output file, under the name Kaggle lists it by. */
const query = `userName=${encodeURIComponent(credential.username)}&kernelSlug=${encodeURIComponent(slug.split('/')[1])}`;
const listed = await fetch(`https://www.kaggle.com/api/v1/kernels/output?${query}`, {
  headers: { authorization: `Bearer ${credential.key}` },
}).then((answer) => answer.json());
const files = Array.isArray(listed?.files) ? listed.files : [];
const saved = [];
for (const entry of files) {
  const name = entry.fileName ?? entry.fileNameNullable;
  const url = entry.url ?? entry.urlNullable;
  if (typeof name !== 'string' || typeof url !== 'string') continue;
  if (name.split('/').some((part) => part === '..' || part === '')) continue;
  let answer = await fetch(url, { headers: { authorization: `Bearer ${credential.key}` } });
  if (!answer.ok) answer = await fetch(url);
  if (!answer.ok) {
    console.log(`could not download ${name}: ${answer.status}`);
    continue;
  }
  const target = path.join(out, 'kaggle', name);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, new Uint8Array(await answer.arrayBuffer()));
  saved.push(name);
}
console.log(`${saved.length} files saved under ${path.join(out, 'kaggle')}. Final state: ${launcher.view(attemptId).state}.`);
const after = readQuota(book);
console.log(`Kepler's count now: ${formatHours(after.spentHours)} h used this week, ${formatHours(after.remainingHours)} h left.`);
