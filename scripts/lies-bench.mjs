#!/usr/bin/env node
/**
 * Run the lie corpus and write the count a release gate can read.
 *
 * A miss and a false positive are both failures: the first says a check is decoration, the second
 * says it will be muted by the first person who sees it.
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { checkRuntime } from '../src/shared/invariants/runtime.ts';
import { healthyInput, lieCases } from '../src/shared/invariants/lies.ts';

const root = path.resolve(import.meta.dirname, '..');
const cases = lieCases();
const missed = [];
const rows = [];
for (const lie of cases) {
  const findings = checkRuntime(lie.input);
  const caught = findings.some((finding) => finding.code === lie.code);
  if (!caught) missed.push(lie.code);
  rows.push({ code: lie.code, caught, findings: findings.map((finding) => finding.code) });
}
const healthy = checkRuntime(healthyInput());
const document = { generatedAt: new Date().toISOString(), cases: cases.length, caught: cases.length - missed.length, missed, falsePositives: healthy.map((finding) => finding.code), rows };
writeFileSync(path.join(root, 'docs', 'lies.json'), `${JSON.stringify(document, null, 2)}\n`);
for (const row of rows) console.log(`${row.caught ? 'caught' : 'MISSED'} ${row.code}`);
console.log(`lies: ${document.caught} of ${document.cases} caught, ${healthy.length} false positive(s)`);
if (missed.length > 0 || healthy.length > 0) process.exit(1);
