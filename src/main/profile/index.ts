/**
 * Your local profile (K31, M9): everything Kepler itself keeps on this machine, to take with you or
 * to remove.
 *
 * What is in it: Kepler's own databases (attempts, designs, search, sweeps, terminal, the main
 * store), its JSON records (model tests, consent, pinned keys), the `profile` folder, and its logs
 * and crash notes. What is not: Electron's browser caches, which Kepler did not write, and your
 * projects, which live where you put them.
 *
 * Secrets never leave the Keychain: an export copies no key. Deleting the profile also removes
 * Kepler's Keychain items (provider keys, the Hub and Kaggle tokens, the signing key), after a
 * typed confirmation, because "delete everything" that left a key behind would not be everything.
 */
import { createHash } from 'node:crypto';
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** The Keychain services Kepler writes; nothing else in the Keychain is touched. */
export const KEPLER_SERVICES = ['kepler-provider-key', 'kepler-hub-token', 'kepler-kaggle', 'kepler-envelope-key', 'kepler-account'] as const;

export const DELETE_PHRASE = 'delete my profile';

/** Kepler's own folders; installed environments (Python, LeRobot) are left out: they are software, not yours. */
const FOLDERS = new Set(['profile', 'logs', 'crashes', 'model-tests', 'experiments', 'registry', 'rehearsal', 'releases', 'rig-frames', 'rigs', 'sim-logs', 'suites']);
const OWNED = /\.(db|db-wal|db-shm|db-journal|json)$/;

/** Electron's own files share the folder; these names are never Kepler's. */
const ELECTRON = /^(declarative_performance_observer\.db|Cookies|Trust Tokens|DIPS)/;

export async function profileEntries(userData: string): Promise<string[]> {
  const names = await readdir(userData).catch(() => [] as string[]);
  const owned: string[] = [];
  for (const name of names.sort()) {
    if (ELECTRON.test(name)) continue;
    const info = await stat(path.join(userData, name)).catch(() => null);
    if (info === null) continue;
    if (info.isDirectory() ? FOLDERS.has(name) : OWNED.test(name)) owned.push(name);
  }
  return owned;
}

async function filesUnder(root: string, base = root): Promise<string[]> {
  const info = await stat(root);
  if (!info.isDirectory()) return [path.relative(base, root)];
  const out: string[] = [];
  for (const name of (await readdir(root)).sort()) out.push(...(await filesUnder(path.join(root, name), base)));
  return out;
}

export interface ProfileExport {
  readonly folder: string;
  readonly files: number;
  readonly bytes: number;
  readonly line: string;
  readonly sentence: string;
}

export async function exportProfile(userData: string, into: string, now: Date = new Date()): Promise<ProfileExport> {
  const stamp = now.toISOString().slice(0, 19).replace(/[-:T]/g, '').replace(/^(\d{8})/, '$1-');
  const folder = path.join(into, `kepler-profile-${stamp}`);
  await mkdir(folder, { recursive: true });
  const entries = await profileEntries(userData);
  for (const name of entries) await cp(path.join(userData, name), path.join(folder, name), { recursive: true });
  const files = (await filesUnder(folder)).filter((file) => file !== 'manifest.json');
  let bytes = 0;
  const manifest: { path: string; sha256: string; bytes: number }[] = [];
  for (const file of files) {
    const data = await readFile(path.join(folder, file));
    bytes += data.length;
    manifest.push({ path: file, sha256: createHash('sha256').update(data).digest('hex'), bytes: data.length });
  }
  await writeFile(
    path.join(folder, 'manifest.json'),
    `${JSON.stringify({ version: 1, kind: 'kepler-profile', exportedAt: now.toISOString(), secrets: 'none: keys stay in the Keychain', files: manifest }, null, 2)}\n`,
  );
  const size = bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`;
  return {
    folder,
    files: files.length,
    bytes,
    line: `Exported ${String(files.length)} files · ${size}`,
    sentence: `Your profile is at ${folder}, with a manifest of every file's SHA-256. No key or token was copied: they stay in the Keychain.`,
  };
}

export interface ProfileDeletion {
  readonly deleted: boolean;
  readonly removed: readonly string[];
  readonly keys: readonly string[];
  readonly line: string;
  readonly sentence: string;
}

export async function deleteProfile(
  userData: string,
  confirmation: string,
  clearSecrets: (service: string) => Promise<boolean>,
): Promise<ProfileDeletion> {
  if (confirmation.trim().toLowerCase() !== DELETE_PHRASE) {
    return { deleted: false, removed: [], keys: [], line: 'Not deleted', sentence: `Type "${DELETE_PHRASE}" to delete your profile; nothing was removed.` };
  }
  const removed = await profileEntries(userData);
  for (const name of removed) await rm(path.join(userData, name), { recursive: true, force: true });
  const keys: string[] = [];
  for (const service of KEPLER_SERVICES) if (await clearSecrets(service).catch(() => false)) keys.push(service);
  return {
    deleted: true,
    removed,
    keys,
    line: `Deleted ${String(removed.length)} items · ${String(keys.length)} keys`,
    sentence: `Kepler removed its records on this machine${keys.length === 0 ? '' : ` and ${String(keys.length)} Keychain items (${keys.join(', ')})`}; your projects are untouched. Kepler restarts empty.`,
  };
}
