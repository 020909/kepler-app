/**
 * Link check for the documents that ship.
 *
 * A landscape note whose link 404s is a claim nobody can follow, and the plan's K0.2 test
 * names this script rather than a person's memory. It checks two things separately: a URL
 * answers, and a relative path inside the repository exists. Network is opt-in with --online,
 * because a release gate that needs the internet fails for the wrong reason on a plane.
 */
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const files = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
const online = process.argv.includes('--online');
const targets = files.length > 0 ? files : ['docs/landscape-2026-12.md'];

const URL_IN_TEXT = /https?:\/\/[^\s)<>\]]+/g;
const LOCAL_IN_TEXT = /\]\(([^)#]+)(?:#[^)]*)?\)/g;

let failures = 0;
for (const target of targets) {
  const file = path.join(root, target);
  const text = await readFile(file, 'utf8');
  for (const match of text.matchAll(LOCAL_IN_TEXT)) {
    const link = match[1];
    if (link === undefined || link.startsWith('http') || link.startsWith('mailto:')) continue;
    const exists = await stat(path.resolve(path.dirname(file), link)).catch(() => null);
    if (exists === null) {
      console.error(`${target}: missing local link ${link}`);
      failures += 1;
    }
  }
  if (!online) continue;
  for (const match of text.matchAll(URL_IN_TEXT)) {
    const url = match[0];
    try {
      const response = await fetch(url, { method: 'HEAD', redirect: 'follow', signal: AbortSignal.timeout(10_000) });
      if (!response.ok) {
        console.error(`${target}: ${url} answered ${response.status}`);
        failures += 1;
      }
    } catch (error) {
      console.error(`${target}: ${url} did not answer (${error instanceof Error ? error.message : String(error)})`);
      failures += 1;
    }
  }
}

console.log(`links: ${targets.length} file(s), ${online ? 'online' : 'local only'}, ${failures} failure(s)`);
process.exit(failures === 0 ? 0 : 1);
