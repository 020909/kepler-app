#!/usr/bin/env node
/**
 * The credential, against the real keychain, on a service of its own.
 *
 * The suite drives this path in memory so it never writes over the item a person saved and never
 * depends on `security` being answerable from inside the test runner. This harness is the other
 * half: the same code against the real login keychain, on a throwaway service, printing what it
 * measured. It writes nothing a person owns and removes what it wrote.
 *
 *   pnpm demo:credential
 */
import { execSync, spawnSync } from 'node:child_process';

const ROOT = new URL('..', import.meta.url).pathname;
const SERVICE = `kepler-credential-proof-${String(process.pid)}`;
process.env['KEPLER_KEYCHAIN_SERVICE'] = SERVICE;

const credentials = await import(`${ROOT}src/main/credentials/index.ts`);
const SECRET = 'kepler-proof-key-not-a-real-credential';
const now = () => Number(process.hrtime.bigint() / 1_000_000n);

console.log(`kepler-credential: service ${SERVICE}`);

let started = now();
await credentials.forgetInKeychain();
console.log(`kepler-credential: absent at start ${String((await credentials.keychainCredential()) === null)} (${String(now() - started)} ms)`);

/** The process table, sampled while the write is in flight: a key in an argv is visible there. */
const leaks = [];
const sampler = setInterval(() => {
  const table = execSync('ps -Ao args', { encoding: 'utf8' });
  for (const line of table.split('\n')) if (line.trimStart().startsWith('security') && line.includes(SECRET)) leaks.push(line.trim());
}, 1);

started = now();
await credentials.storeInKeychain({ username: 'proof', key: SECRET });
clearInterval(sampler);
console.log(`kepler-credential: saved in ${String(now() - started)} ms, process-table samples carrying the key ${String(leaks.length)}`);

started = now();
const read = await credentials.keychainCredential();
console.log(`kepler-credential: read back ${String(read?.username)} matches ${String(read?.key === SECRET)} (${String(now() - started)} ms)`);

const status = await credentials.credentialStatus({});
console.log(`kepler-credential: status ${JSON.stringify(status)}`);
console.log(`kepler-credential: status carries the key ${String(JSON.stringify(status).includes(SECRET))}`);

/** A replaced credential is the one used: the item is keyed on service and account. */
await credentials.storeInKeychain({ username: 'proof-two', key: `${SECRET}-two` });
const replaced = await credentials.keychainCredential();
const items = spawnSync('security', ['find-generic-password', '-s', SERVICE], { encoding: 'utf8' }).stdout.split('\n').filter((line) => line.includes('"acct"')).length;
console.log(`kepler-credential: replaced under a new username reads ${String(replaced?.username)} matches ${String(replaced?.key === `${SECRET}-two`)} with ${String(items)} item`);

started = now();
const forgotten = await credentials.forgetInKeychain();
console.log(`kepler-credential: forgotten ${String(forgotten)} in ${String(now() - started)} ms, absent at end ${String((await credentials.keychainCredential()) === null)}`);

const left = spawnSync('security', ['find-generic-password', '-s', SERVICE], { encoding: 'utf8' }).status;
console.log(`kepler-credential: items left under the service ${left === 0 ? 'one or more (a failure)' : 'none'}`);
