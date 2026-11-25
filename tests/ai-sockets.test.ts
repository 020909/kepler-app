// @vitest-environment node
/**
 * The egress gate is the only thing in the product that opens a socket for inference,
 * and this test is what makes that sentence checkable rather than aspirational.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ALLOWED = new Set(['src/main/ai/egress.ts']);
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
