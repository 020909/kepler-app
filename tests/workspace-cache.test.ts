// @vitest-environment node
/**
 * The workspace cache: app-data only, identity-keyed, invalidated by a file's mtime and size.
 *
 * The test never writes a sidecar through `write`; it proves the project stays untouched until
 * `exportSidecar` is called. It then changes, adds and removes files and expects a stale answer, and
 * checks that the sidecar itself does not invalidate the cache entry.
 */
import { mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WorkspaceCache, projectIdentity } from '../src/main/discovery/cache.ts';
import type { WorkspaceReport } from '../src/shared/workspace.ts';

let root: string;
let appData: string;
let cache: WorkspaceCache;

function report(): WorkspaceReport {
  return {
    schema: 'kepler.workspace.v0.1',
    root,
    generatedAt: '2026-12-01T00:00:00.000Z',
    robots: [],
    sensors: [],
    datasets: [],
    worlds: [],
    simulators: [],
    policies: [],
    commands: [],
    compute: [],
    unknowns: [],
    diagnostics: [],
    bounds: { filesScanned: 0, filesSkipped: 0, bytesRead: 0, seconds: 0, skipped: [], cancelled: false },
  };
}

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'kepler-cache-root-'));
  appData = await mkdtemp(path.join(tmpdir(), 'kepler-cache-data-'));
  cache = new WorkspaceCache(path.join(appData, 'workspace-cache'));
  await mkdir(path.join(root, 'config'), { recursive: true });
  await writeFile(path.join(root, 'a.txt'), 'one\n', 'utf8');
  await writeFile(path.join(root, 'config', 'b.yaml'), 'seed: 7\n', 'utf8');
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
  await rm(appData, { recursive: true, force: true });
});

describe('the workspace cache', () => {
  it('writes into app data only, then reads the same report back', async () => {
    expect((await cache.read(root)).state).toBe('miss');
    const written = await cache.write(root, report());
    expect(written.file.startsWith(path.resolve(appData))).toBe(true);
    await expect(stat(written.file)).resolves.toBeDefined();
    await expect(stat(path.join(root, '.kepler'))).rejects.toThrow();
    const read = await cache.read(root);
    expect(read.state).toBe('hit');
    if (read.state !== 'hit') throw new Error(read.reason);
    expect(read.report).toEqual(report());
    expect(read.identity.root).toBe(await projectIdentity(root).then((one) => one.root));
  });

  it('goes stale when a file changes, is added or is removed', async () => {
    await cache.write(root, report());
    await writeFile(path.join(root, 'a.txt'), 'one and a half\n', 'utf8');
    const changed = await cache.read(root);
    expect(changed.state).toBe('stale');

    await cache.write(root, report());
    await writeFile(path.join(root, 'new.txt'), 'new\n', 'utf8');
    expect((await cache.read(root)).state).toBe('stale');

    await cache.write(root, report());
    await rm(path.join(root, 'new.txt'));
    expect((await cache.read(root)).state).toBe('stale');
  });

  it('writes a sidecar only when explicitly exported, and the sidecar does not invalidate the cache', async () => {
    await cache.write(root, report());
    const sidecar = await cache.exportSidecar(root, report());
    expect(sidecar).toBe(path.join(path.resolve(root), '.kepler', 'workspace.v0.1.json'));
    const written = JSON.parse(await readFile(sidecar, 'utf8')) as WorkspaceReport;
    expect(written.schema).toBe('kepler.workspace.v0.1');
    const read = await cache.read(root);
    expect(read.state).toBe('hit');
  });

  it('names the project by its real path and git head, and clears by identity', async () => {
    const identity = await projectIdentity(root);
    expect(identity.root).toBe(await realpath(root));
    expect(identity.git === null || /^[0-9a-f]{40}$/.test(identity.git)).toBe(true);
    await cache.write(root, report());
    await cache.clear(root);
    expect((await cache.read(root)).state).toBe('miss');
  });
});
