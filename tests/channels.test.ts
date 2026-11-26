// @vitest-environment node
/**
 * Every call the renderer can make has a handler behind it.
 *
 * A bridge method with no registered channel does not throw when the app starts: it
 * throws the first time somebody presses the key, in front of them, with the message
 * Electron writes. This test reads the preload's channel names and the main process's
 * registrations and fails on any name that is on one side only.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const PRELOAD = 'src/preload/index.ts';
/**
 * The handlers live in one module per group, and a group that owns its own record — the expectation
 * is one — mounts from the registry while keeping its constants beside its store. So the scan covers
 * the whole main process rather than the facade's folder: a channel registered anywhere in it is a
 * channel the preload can reach, and this test is about the two sides agreeing.
 */
const MAIN = 'src/main';
const FACADE = 'src/main/ipc.ts';
const BRIDGE = 'src/shared/bridge.ts';

async function invoked(): Promise<string[]> {
  const text = await readFile(PRELOAD, 'utf8');
  return [...text.matchAll(/ipcRenderer\.invoke\('([^']+)'/g)].map((match) => match[1]!);
}

/**
 * Every handler the main process registers, read from every file it could be in.
 *
 * The constant and the `ipcMain.handle` that uses it usually share a module, but the map is built
 * across all of them so a group that imports a channel name from its neighbour still resolves.
 */
async function registered(): Promise<string[]> {
  const files = [FACADE];
  for (const entry of await readdir(MAIN, { recursive: true, withFileTypes: true })) {
    // A recursive walk reports the folder each entry came from, and the name alone would lose it.
    const dir = (entry as unknown as { parentPath?: string }).parentPath ?? MAIN;
    if (entry.isFile() && entry.name.endsWith('.ts')) files.push(path.join(dir, entry.name));
  }
  const constants = new Map<string, string>();
  const handlers: string[] = [];
  for (const file of files) {
    const text = await readFile(file, 'utf8');
    for (const match of text.matchAll(/export const ([A-Z_]+) = '([^']+)'/g)) {
      constants.set(match[1]!, match[2]!);
    }
    for (const match of text.matchAll(/ipcMain\.handle\(([A-Z_]+)/g)) handlers.push(match[1]!);
  }
  return handlers.map((name) => constants.get(name) ?? `unresolved:${name}`);
}

describe('the bridge', () => {
  it('registers a handler for every channel the preload invokes', async () => {
    const invokedChannels = await invoked();
    const registeredChannels = await registered();
    expect(invokedChannels.length).toBeGreaterThan(0);
    const missing = invokedChannels.filter((channel) => !registeredChannels.includes(channel));
    expect(missing, `invoked with no handler: ${missing.join(', ')}`).toEqual([]);
  });

  it('registers no handler the preload never uses', async () => {
    const invokedChannels = await invoked();
    const registeredChannels = await registered();
    const unused = registeredChannels.filter((channel) => !invokedChannels.includes(channel));
    expect(unused, `registered but never invoked: ${unused.join(', ')}`).toEqual([]);
  });

  it('gives every bridge method a channel, so a surface cannot print "not exposed"', async () => {
    const bridge = await readFile(BRIDGE, 'utf8');
    const preload = await readFile(PRELOAD, 'utf8');
    const methods = [...bridge.matchAll(/^ {2}(\w+)\(/gm)].map((match) => match[1]!);
    expect(methods.length).toBeGreaterThan(3);
    const missing = methods.filter((method) => !new RegExp(`^ {2}${method}\\(`, 'm').test(preload));
    expect(missing, `declared on the bridge and never implemented: ${missing.join(', ')}`).toEqual([]);
  });
});
