#!/usr/bin/env node
/**
 * Run the model pass: one command, one file, and a status that says whether it ran.
 *
 *   node scripts/model-pass.mjs --model qwen2.5-coder:1.5b --out model-pass.json
 *   node scripts/model-pass.mjs --dry-run
 *
 * `unrun` exits zero, because a machine below the memory floor is not a broken model and
 * reporting it as one is how a harness teaches people to distrust it.
 */
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const arg = (name, fallback) => {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? fallback : process.argv[index + 1];
};

const model = arg('model', 'qwen2.5-coder:1.5b');
const out = path.resolve(root, arg('out', 'model-pass.json'));
const dryRun = process.argv.includes('--dry-run');

const { runModelPass } = await import(pathToFileURL(path.join(root, 'src/main/ai/model-pass.ts')).href);
const result = await runModelPass({
  model,
  casesFile: path.join(root, 'fixtures/repair-cases.json'),
  schemaFile: path.join(root, 'fixtures/demo/source/train_diffusion_unet_image_workspace.py'),
  out,
  dryRun,
});

console.log(`model-pass: ${result.status} · ${result.reason ?? 'ran'}`);
if (result.status === 'completed') {
  console.log(`model-pass: ${result.acceptLine}`);
  console.log(`model-pass: ${result.closureLine}`);
  console.log(`model-pass: agreed with the fixture on ${result.agreedWithFixture} of ${result.cases} cases`);
}
process.exit(result.status === 'failed' ? 1 : 0);
