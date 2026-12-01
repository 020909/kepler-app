#!/usr/bin/env node
/**
 * Resolve every link a document cites, from the shell, with the exit code carrying the answer.
 *
 * `docs/landscape-2026-12.md` says what three shipped products do and points at the page that says it. A
 * page that has moved turns that sentence into an unfalsifiable claim: nobody reading the plan can check
 * what Foxglove, LeRobot or Isaac shipped, and the person who trusts the sentence cannot find out that it
 * stopped being true. So the links are fetched, not trusted, and a dead one fails the gate.
 *
 * HEAD first because it is cheap and most documentation hosts answer it; a GET when the host refuses HEAD
 * (405) or guards it (403), because a link that only works for a browser is not a link a person can check
 * from a terminal. Redirects are followed for the same reason: a moved page that forwards is still the
 * page the document meant. The status is printed per URL, so a failure names the line that caused it.
 *
 *   node scripts/check-links.mjs                     # docs/landscape-2026-12.md
 *   node scripts/check-links.mjs docs/claims.md      # any number of files
 *
 * Exit codes: 0 every link resolved, 1 at least one did not, 2 a file could not be read.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const DEFAULT_FILES = ['docs/landscape-2026-12.md'];
const TIMEOUT_MS = 20_000;
const ATTEMPTS = 2;
const CONCURRENCY = 4;

/** Markdown links only: a bare URL in prose is not a citation and is not checked. */
function linksIn(text) {
  const found = new Set();
  for (const match of text.matchAll(/\]\((https?:\/\/[^)\s]+)\)/g)) {
    found.add(match[1].replace(/[.,;]$/, ''));
  }
  return [...found];
}

async function resolveOnce(url) {
  const attempt = async (method) => {
    const response = await fetch(url, {
      method,
      redirect: 'follow',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'user-agent': 'kepler-link-check/1.0', accept: 'text/html,text/markdown,*/*' },
    });
    await response.body?.cancel();
    return response.status;
  };
  let status = await attempt('HEAD');
  if (status === 405 || status === 403 || status === 501) status = await attempt('GET');
  return status;
}

async function resolve(url) {
  let status = 0;
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    try {
      status = await resolveOnce(url);
      if (status >= 200 && status < 400) return status;
    } catch (error) {
      status = 0;
    }
  }
  return status;
}

async function main() {
  const named = process.argv.slice(2).filter((argument) => !argument.startsWith('--'));
  const files = named.length > 0 ? named : DEFAULT_FILES;
  const entries = [];
  for (const file of files) {
    const absolute = path.resolve(ROOT, file);
    let text;
    try {
      text = await readFile(absolute, 'utf8');
    } catch {
      console.error(`links: cannot read ${file}`);
      process.exit(2);
    }
    for (const url of linksIn(text)) entries.push({ file, url });
  }
  if (entries.length === 0) {
    console.error(`links: no links found in ${files.join(', ')}`);
    process.exit(2);
  }

  const results = [];
  let cursor = 0;
  const worker = async () => {
    while (cursor < entries.length) {
      const entry = entries[cursor];
      cursor += 1;
      results.push({ ...entry, status: await resolve(entry.url) });
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, entries.length) }, worker));

  results.sort((left, right) => left.url.localeCompare(right.url));
  const dead = results.filter((result) => result.status === 0 || result.status >= 400);
  for (const result of results) {
    const verdict = result.status === 0 ? 'unreachable' : String(result.status);
    console.log(`${verdict.padStart(11)}  ${result.url}  (${result.file})`);
  }
  console.log(`links: ${results.length - dead.length} of ${results.length} resolved`);
  if (dead.length > 0) {
    console.error(`links: ${dead.length} did not resolve, so the document cites a page nobody can read`);
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(`links: failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
