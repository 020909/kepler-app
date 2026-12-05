/**
 * Turn a finished, verified model test into one of Kepler's shipped examples (K31, DX-D3).
 *
 *   node --experimental-strip-types scripts/make-example.mjs <run-id> <name>
 *
 * Copies the run's folder from the app's store into examples/model-tests/<name>/, replaces the
 * Kaggle account name in request.json (and that file's digest in artefact.json, said in
 * EXAMPLE.md) and writes record.json. A pair that is not on the verified list is refused.
 *
 * It does not sign: Kepler's verifier refuses a signature no person was present for, which is what
 * a script's would be. Press Sign on the run in Evaluate (Touch ID), then run this again: the
 * person's bundle is copied with the example and checked with bin/kepler-verify.mjs, offline.
 */
import { createHash } from 'node:crypto';
import { cp, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { verifierOpinion } from '../src/main/verifier/index.ts';
import { isVerified } from '../src/shared/model-test.ts';

const [id, name] = process.argv.slice(2);
if (!id || !name || !/^[a-z0-9-]+$/.test(name)) {
  console.error('usage: make-example.mjs <run-id> <name: lowercase-with-dashes>');
  process.exit(2);
}
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const store = JSON.parse(await readFile(path.join(homedir(), 'Library', 'Application Support', 'kepler', 'model-tests.json'), 'utf8'));
const run = store.runs.find((one) => one.id === id);
if (run === undefined || run.state !== 'done' || run.folder === null) throw new Error(`${id} is not a finished test`);
const verified = isVerified(run.request.modelId, run.revisions[0] ?? null, run.request.benchmark);
if (!verified) throw new Error(`${run.request.modelId} on ${run.request.benchmark} is not on the verified list`);

const target = path.join(root, 'examples', 'model-tests', name);
await rm(target, { recursive: true, force: true });
await cp(run.folder, target, { recursive: true });

/** The account name is the owner's, not the example's. */
const requestFile = path.join(target, 'request.json');
const request = (await readFile(requestFile, 'utf8')).replace(/"slug":\s*"[^"/]+\//, '"slug": "kaggle-user/');
await writeFile(requestFile, request);
const manifestFile = path.join(target, 'artefact.json');
const manifest = JSON.parse(await readFile(manifestFile, 'utf8'));
for (const entry of manifest.entries) {
  if (entry.path === 'request.json') {
    const bytes = await readFile(requestFile);
    entry.digest = `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
    entry.bytes = bytes.length;
  }
}
await writeFile(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);

const { kaggle: _kaggle, folder: _folder, ...kept } = run;
await writeFile(path.join(target, 'record.json'), `${JSON.stringify({ ...kept, verified: true, kaggle: null, folder: null }, null, 2)}\n`);
await writeFile(
  path.join(target, 'EXAMPLE.md'),
  `# ${run.request.modelId} on ${run.request.benchmark}\n\nA real Kepler model test, run on a free Kaggle T4 on ${run.startedAt.slice(0, 10)} (LeRobot 0.7.0). Copied from the app's store by \`scripts/make-example.mjs\`; the only change is the Kaggle account name in \`request.json\`, whose digest in \`artefact.json\` was recomputed. When the run was signed by a person, the bundle is in \`bundle/a\`:\n\n    node bin/kepler-verify.mjs examples/model-tests/${name}/bundle/a\n`,
);

const bundle = path.join(target, 'bundle', 'a');
if (!existsSync(bundle)) {
  console.log(`Shipped unsigned: press Sign on ${id} in Evaluate (Touch ID), then run this again to include the bundle.`);
} else {
  const opinion = await verifierOpinion(path.join(root, 'bin', 'kepler-verify.mjs'), bundle);
  console.log(`bundle: ${opinion.verdict ?? opinion.refused ?? 'no verdict'}`);
  if (!/verdict\s+ok$/.test(opinion.verdict ?? '')) process.exit(1);
}
