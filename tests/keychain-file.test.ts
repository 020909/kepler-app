import { describe, expect, it } from 'vitest';
import { mkdtempSync, statSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { clearSecrets, deleteSecret, describeSecret, fileSecurity, hasSecret, readSecret, writeSecret } from '../src/main/keychain/index.ts';

describe('the keychain off macOS', () => {
  const fresh = () => path.join(mkdtempSync(path.join(tmpdir(), 'kepler-keyfile-')), 'k', 'keychain.json');

  it('writes, reads, describes and deletes through the same calls as macOS', async () => {
    const file = fresh();
    const run = fileSecurity(file);
    await writeSecret('kepler-kaggle', 'robot-lab', 'k"ey\\1', run);
    expect(await readSecret('kepler-kaggle', { run })).toBe('k"ey\\1');
    expect(await readSecret('kepler-kaggle', { account: 'robot-lab', run })).toBe('k"ey\\1');
    expect(await readSecret('kepler-kaggle', { account: 'other', run })).toBeNull();
    expect(await describeSecret('kepler-kaggle', run)).toEqual({ account: 'robot-lab' });
    expect(await hasSecret('kepler-kaggle', { account: 'robot-lab', run })).toBe(true);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(statSync(path.dirname(file)).mode & 0o777).toBe(0o700);
    expect(await deleteSecret('kepler-kaggle', { account: 'robot-lab', run })).toBe(true);
    expect(await readSecret('kepler-kaggle', { run })).toBeNull();
  });

  it('keeps one item per service and account, and clears a whole service', async () => {
    const file = fresh();
    const run = fileSecurity(file);
    await writeSecret('kepler-model-keys', 'anthropic', 'a1', run);
    await writeSecret('kepler-model-keys', 'openai', 'o1', run);
    await writeSecret('kepler-model-keys', 'anthropic', 'a2', run);
    expect(await readSecret('kepler-model-keys', { account: 'anthropic', run })).toBe('a2');
    expect(await readSecret('kepler-model-keys', { account: 'openai', run })).toBe('o1');
    expect(JSON.parse(readFileSync(file, 'utf8'))).toHaveLength(2);
    expect(await clearSecrets('kepler-model-keys', run)).toBe(true);
    expect(await hasSecret('kepler-model-keys', { run })).toBe(false);
  });
});
