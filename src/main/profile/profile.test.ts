import { mkdtemp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { deleteProfile, DELETE_PHRASE, exportProfile, KEPLER_SERVICES, profileEntries } from './index.ts';

async function userData(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), 'kepler-profile-'));
  await writeFile(path.join(root, 'kepler.db'), 'db');
  await writeFile(path.join(root, 'attempts.db-wal'), '');
  await writeFile(path.join(root, 'model-tests.json'), '[]');
  await mkdir(path.join(root, 'profile'));
  await writeFile(path.join(root, 'profile', 'mcp.json'), '{}');
  /** Electron's own files and an installed environment: never part of the profile. */
  await writeFile(path.join(root, 'Cookies'), 'c');
  await writeFile(path.join(root, 'declarative_performance_observer.db'), 'x');
  await mkdir(path.join(root, 'GPUCache'));
  await mkdir(path.join(root, 'lerobot-venv'));
  return root;
}

describe('local profile (K31, M9)', () => {
  it("lists only Kepler's own files", async () => {
    expect(await profileEntries(await userData())).toEqual(['attempts.db-wal', 'kepler.db', 'model-tests.json', 'profile']);
  });

  it('exports them with a SHA-256 manifest and no secrets', async () => {
    const into = await mkdtemp(path.join(tmpdir(), 'kepler-export-'));
    const made = await exportProfile(await userData(), into, new Date('2026-12-04T20:00:00Z'));
    expect(path.basename(made.folder)).toBe('kepler-profile-20261204-200000');
    expect(made.files).toBe(4);
    const manifest = JSON.parse(await readFile(path.join(made.folder, 'manifest.json'), 'utf8')) as { files: { path: string; sha256: string }[]; secrets: string };
    expect(manifest.files.map((file) => file.path)).toEqual(['attempts.db-wal', 'kepler.db', 'model-tests.json', path.join('profile', 'mcp.json')]);
    expect(manifest.secrets).toMatch(/Keychain/);
    expect(made.line).toMatch(/^Exported 4 files/);
  });

  it('deletes nothing without the typed phrase', async () => {
    const root = await userData();
    const cleared: string[] = [];
    const answer = await deleteProfile(root, 'yes', async (service) => (cleared.push(service), true));
    expect(answer.deleted).toBe(false);
    expect(cleared).toEqual([]);
    expect((await readdir(root)).length).toBe(8);
  });

  it("deletes Kepler's files and Keychain items, and leaves Electron's", async () => {
    const root = await userData();
    const cleared: string[] = [];
    const answer = await deleteProfile(root, DELETE_PHRASE, async (service) => (cleared.push(service), service !== 'kepler-kaggle'));
    expect(answer.deleted).toBe(true);
    expect(cleared).toEqual([...KEPLER_SERVICES]);
    expect(answer.keys).toEqual(['kepler-provider-key', 'kepler-hub-token', 'kepler-envelope-key', 'kepler-account']);
    expect((await readdir(root)).sort()).toEqual(['Cookies', 'GPUCache', 'declarative_performance_observer.db', 'lerobot-venv']);
  });
});
