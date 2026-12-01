#!/usr/bin/env node
/**
 * What the four built-in models look like inside the embodiment contract.
 *
 * `pnpm conformance` downloads them and asserts the workspace scan; this is the second read, through
 * the parser a person will actually use, and it prints the counts the plan's any-robot table cites.
 * A model whose file is absent is a failure rather than a zero: a report that silently lists three
 * robots is the kind of partial result this project refuses.
 */
import path from 'node:path';
import { BUILTIN_MJCF, loadMjcfBuiltin } from '../src/main/embodiment/mjcf-builtins.ts';

const root = path.resolve(import.meta.dirname, '..');
const cache = path.join(root, '.cache', 'conformance', 'mujoco-menagerie');
const rows = [];
let missing = 0;
for (const builtin of BUILTIN_MJCF) {
  const embodiment = loadMjcfBuiltin(builtin.id, cache);
  if (embodiment === null) {
    missing += 1;
    console.log(`${builtin.id}: MISSING at ${path.join(cache, builtin.directory, builtin.file)}`);
    continue;
  }
  rows.push({ id: builtin.id, kind: embodiment.kind, links: embodiment.links.length, joints: embodiment.joints.length, channels: embodiment.actionSpace.channels.length, unsupported: embodiment.unsupported.length });
  console.log(`${builtin.id}: ${embodiment.kind} ${embodiment.links.length} links, ${embodiment.joints.length} joints, ${embodiment.actionSpace.channels.length} action channels, ${embodiment.unsupported.length} unsupported`);
}
if (process.argv.includes('--json')) console.log(JSON.stringify(rows, null, 2));
if (missing > 0) {
  console.error(`robots:import: ${missing} model(s) missing. Run pnpm conformance first.`);
  process.exit(1);
}
