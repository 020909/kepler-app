// @vitest-environment node
/**
 * The egress gate is the only thing in the product that opens a socket for inference,
 * and this test is what makes that sentence checkable rather than aspirational.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Two files may open a socket, and both are named with the reason.
 *
 * `egress.ts` is the product's only inference path. `model-pass.ts` is the measurement
 * harness: it runs with the application closed, is never packaged, and the test below
 * asserts that its only host is the loopback one.
 */
/**
 * Files allowed to open a socket.
 *
 * `remote/kaggle.ts` is on this list because a remote job is egress by definition — the whole point
 * of the launcher is to ask another machine to do the work. The exception is bounded rather than
 * trusted: `tests/remote.test.ts` asserts the only hosts that driver talks to are Kaggle's API and
 * its output bucket, so a second destination cannot appear without that test failing.
 */
/**
 * `hub/client.ts` and `hub/download.ts` are on this list for the same reason `remote/kaggle.ts` is:
 * fetching a dataset is egress by definition, and the Hub is not an inference provider, so routing it
 * through the inference gate would classify a 50 GB parquet against a model ceiling it was never meant
 * for. The exception is bounded rather than trusted: `tests/hub.test.ts` asserts the only host literal
 * anywhere under `src/main/hub/` is the Hub's own, and every call takes an injectable transport so a
 * test can drive the client against 127.0.0.1 without a socket to the outside.
 *
 * `skills/install.ts` is the fourth kind of egress: a person asks for one procedure from a GitHub URL
 * they paste. It is not inference and not a dataset, so the inference gate is the wrong shape. The
 * exception is bounded: `rawGithubUrl` accepts only HTTPS on github.com or raw.githubusercontent.com,
 * refuses credentials in the URL, caps the body at 256 KB, and `tests/skill-install.test.ts` drives
 * every path through an injected fetch so no test opens the socket. The exception is by file, not by
 * line: `install.ts` also parses and writes, and only its `#fetchSkill` calls the injected fetch. The
 * URL gate and the injected-fetch tests are what bound that call, not this test.
 */
const ALLOWED = new Set([
  'src/main/ai/egress.ts',
  'src/main/ai/model-pass.ts',
  'src/main/remote/kaggle.ts',
  'src/main/hub/client.ts',
  'src/main/hub/download.ts',
  'src/main/skills/install.ts',
]);
const ROOTS = ['src/main', 'src/preload', 'src/renderer/src', 'src/shared'];

const SOCKET = /\b(?:fetch\(|https?\.request|https?\.get|net\.connect|new WebSocket|createConnection|ipcRenderer\.sendTo)\b/;

async function files(root: string): Promise<string[]> {
  const found: string[] = [];
  const walk = async (directory: string): Promise<void> => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (/\.(ts|tsx|mjs|js)$/.test(entry.name)) found.push(full);
    }
  };
  await walk(root);
  return found;
}

describe('the measurement harness', () => {
  /**
   * The socket test allows `model-pass.ts` because it is never packaged. That reason holds
   * only while nothing imports it, so this is the assertion that keeps it true: one import
   * from the application would put a second inference path inside the bundle, and no other
   * test would notice.
   */
  it('is imported by nothing under src, which is what makes it unpackageable', async () => {
    const importers: string[] = [];
    for (const root of ROOTS) {
      for (const file of await files(root)) {
        if (path.basename(file) === 'model-pass.ts') continue;
        const text = await readFile(file, 'utf8');
        if (/from\s+['"][^'"]*model-pass(\.ts)?['"]/.test(text) || /import\(['"][^'"]*model-pass/.test(text)) {
          importers.push(file);
        }
      }
    }
    expect(importers, `model-pass is imported by ${importers.join(', ')}`).toEqual([]);
  });

  it('can reach the loopback address and nothing else', async () => {
    const text = await readFile('src/main/ai/model-pass.ts', 'utf8');
    const hosts = [...text.matchAll(/https?:\/\/([a-z0-9.\-:]+)/gi)].map((match) => match[1]);
    expect(hosts.length).toBeGreaterThan(0);
    for (const host of hosts) {
      expect(host, 'the model pass may only talk to this machine').toMatch(/^127\.0\.0\.1/);
    }
  });
});

describe('the socket rule', () => {
  it('is broken by nothing outside the egress gate', async () => {
    const offenders: string[] = [];
    for (const root of ROOTS) {
      for (const file of await files(root)) {
        const relative = file.split(path.sep).join('/');
        if (ALLOWED.has(relative)) continue;
        const text = await readFile(file, 'utf8');
        for (const line of text.split('\n')) {
          if (SOCKET.test(line) && !line.trimStart().startsWith('*') && !line.trimStart().startsWith('//')) {
            offenders.push(`${relative}: ${line.trim()}`);
          }
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
