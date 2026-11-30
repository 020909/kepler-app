// @vitest-environment node
/**
 * The credential a headless run carries, and the one thing it may never do.
 *
 * A session that exports `KAGGLE_USERNAME` and `KAGGLE_KEY` can train without anything being written
 * to a disk, which is how this build's first real fine-tune is meant to run. The safety property is
 * not "it works" — it is that the key reaches **one header** and nothing else: not an error message
 * when the service quotes it back, not a note in the attempt, not a file under the run's folder.
 */
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { environmentCredential } from '../src/main/credentials/index.ts';
import { KaggleDriver, readKaggleCredential } from '../src/main/remote/kaggle.ts';
import { AttemptBook } from '../src/main/attempts/index.ts';
import { RemoteLauncher } from '../src/main/remote/index.ts';

const KEY = 'KGAT_probe_key_0123456789abcdef';
const ENV = { KAGGLE_USERNAME: ' aly ', KAGGLE_KEY: ` ${KEY} ` } as NodeJS.ProcessEnv;

let workspace: string;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-credential-'));
});

afterEach(async () => {
  delete process.env['KAGGLE_USERNAME'];
  delete process.env['KAGGLE_KEY'];
  await rm(workspace, { recursive: true, force: true });
});

describe('the environment credential', () => {
  it('is read from the two names and nowhere else', () => {
    expect(environmentCredential(ENV)).toEqual({ username: 'aly', key: KEY });
  });

  it('answers null for a half-configured pair rather than naming the half that is set', () => {
    expect(environmentCredential({ KAGGLE_USERNAME: 'aly' } as NodeJS.ProcessEnv)).toBeNull();
    expect(environmentCredential({ KAGGLE_KEY: KEY } as NodeJS.ProcessEnv)).toBeNull();
    expect(environmentCredential({} as NodeJS.ProcessEnv)).toBeNull();
  });

  it('is the first path the driver reads, before the keychain and the file', async () => {
    process.env['KAGGLE_USERNAME'] = 'aly';
    process.env['KAGGLE_KEY'] = KEY;
    expect(await readKaggleCredential(workspace)).toEqual({ username: 'aly', key: KEY });
  });

  it('names all three paths when none of them carries anything', async () => {
    delete process.env['KAGGLE_USERNAME'];
    delete process.env['KAGGLE_KEY'];
    const said = await readKaggleCredential(workspace, async () => ({ code: 1, stdout: '', stderr: '' })).catch((error: unknown) => String(error));
    expect(said).toContain('KAGGLE_USERNAME');
    expect(said).toContain('kaggle.json');
    expect(said).toContain("Kepler's Kaggle credentials");
  });
});

describe('what the key may reach', () => {
  /**
   * A service that refuses **and quotes the token it was given**, which is what a real one does: the
   * push answers `200` with `hasError` and the message is where a key leaks.
   */
  const quotingFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const header = new Headers(init?.headers).get('authorization') ?? '';
    return new Response(JSON.stringify({ hasError: true, error: `bad token ${header.replace('Bearer ', '')}` }), { status: 200 });
  }) as unknown as typeof fetch;

  it('is redacted out of the refusal a service answers with', async () => {
    const driver = new KaggleDriver({
      slug: 'aly/kepler-fit',
      runner: '',
      trainer: 'print(1)\n',
      credential: async () => ({ username: 'aly', key: KEY }),
      fetch: quotingFetch,
    });
    const said = await driver
      .submit({ env: 'x', episodes: 1, seed: 1, policy: 'expert', params: {}, gpu: true }, workspace)
      .catch((error: unknown) => String(error));
    expect(said).toContain('[redacted]');
    expect(said).not.toContain(KEY);
  });

  it('is the one secret the launcher holds, so nothing it writes can carry it', () => {
    const driver = new KaggleDriver({
      slug: 'aly/kepler-fit',
      runner: '',
      trainer: 'print(1)\n',
      credential: async () => ({ username: 'aly', key: KEY }),
      fetch: quotingFetch,
    });
    return expect(driver.secrets()).resolves.toEqual([KEY]);
  });

  it('is in the service note only after redaction, and in no file the launcher writes', async () => {
    const driver = new KaggleDriver({
      slug: 'aly/kepler-fit',
      runner: '',
      trainer: 'print(1)\n',
      credential: async () => ({ username: 'aly', key: KEY }),
      fetch: quotingFetch,
    });
    const book = new AttemptBook({ file: path.join(workspace, 'attempts.db') });
    const launcher = new RemoteLauncher({ book, driver, secrets: await driver.secrets() });
    const folder = path.join(workspace, 'out');
    const record = await launcher.submit('experiment-key-probe', { env: 'x', episodes: 1, seed: 1, policy: 'expert', params: {}, gpu: true }, folder, path.join(folder, 'fit.json'));
    expect(record.note ?? '').not.toContain(KEY);
    const written = await readdir(folder).catch(() => [] as string[]);
    for (const name of written) {
      const text = await readFile(path.join(folder, name), 'utf8').catch(() => '');
      expect(text, `${name} carries the token`).not.toContain(KEY);
    }
  });
});
