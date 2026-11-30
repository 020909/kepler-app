// @vitest-environment node
/**
 * The key store, the settings file, and the sentences that come with each state.
 *
 * The brief's security surface is here: a key reaches the store and nothing else. These assertions
 * are about the four places it must never be — a log line, an argv, a record, a reply — and about the
 * one place it is: the keychain on macOS, a 0600 file elsewhere.
 *
 * A file store is not a keychain and this file says so rather than pretending: the tests assert the
 * mode, the directory mode, and that a widened copy is refused instead of read.
 */
import { chmod, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  describeProviderKey,
  forgetProviderKey,
  keysFile,
  readProviderKey,
  saveProviderKey,
  storageSentence,
  KEYS_FILE_ENV,
} from '../src/main/agent/keys.ts';
import {
  agentStatus,
  clearProvider,
  readSettings,
  settingsFile,
  writeProvider,
} from '../src/main/agent/settings.ts';
import { EMPTY_METER } from '../src/shared/agent.ts';

const SECRET = 'sk-ant-kepler-test-0123456789abcdef';

let workspace: string;
let profile: string;
let previous: string | undefined;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-agent-keys-'));
  profile = path.join(workspace, 'profile');
  previous = process.env[KEYS_FILE_ENV];
  process.env[KEYS_FILE_ENV] = path.join(workspace, '.kepler', 'provider-keys.json');
});

afterEach(async () => {
  if (previous === undefined) delete process.env[KEYS_FILE_ENV];
  else process.env[KEYS_FILE_ENV] = previous;
  await rm(workspace, { recursive: true, force: true });
});

describe('the file store', () => {
  it('writes the key owner-read-write only, in a directory only its owner may enter', async () => {
    await saveProviderKey('anthropic', SECRET);
    const file = keysFile();
    const info = await stat(file);
    const folder = await stat(path.dirname(file));
    expect(info.mode & 0o777).toBe(0o600);
    expect(folder.mode & 0o777).toBe(0o700);
    expect(await readProviderKey('anthropic')).toBe(SECRET);
    expect(await describeProviderKey('anthropic')).toEqual({ present: true, source: 'file' });
  });

  it('keeps one provider’s key out of another provider’s item', async () => {
    await saveProviderKey('anthropic', SECRET);
    await saveProviderKey('openai', 'sk-openai-other-0123456789');
    await forgetProviderKey('anthropic');
    expect(await describeProviderKey('anthropic')).toEqual({ present: false, source: null });
    expect(await readProviderKey('openai')).toBe('sk-openai-other-0123456789');
  });

  it('refuses a file another account can read, rather than reading it', async () => {
    await saveProviderKey('anthropic', SECRET);
    await chmod(keysFile(), 0o644);
    await expect(describeProviderKey('anthropic')).rejects.toThrow(/readable by more than you \(mode 644\)/);
    await expect(describeProviderKey('anthropic')).rejects.toThrow(/chmod 600/);
  });

  it('answers an absence rather than failing on a store that was never written', async () => {
    expect(await describeProviderKey('anthropic')).toEqual({ present: false, source: null });
    expect(await readProviderKey('anthropic')).toBeNull();
  });

  it('never stores a key for a provider that needs none', async () => {
    await expect(saveProviderKey('local', SECRET)).rejects.toThrow(/needs no key/);
  });

  it('names the store in the sentence a person reads', () => {
    expect(storageSentence()).toContain(keysFile());
    expect(storageSentence()).toContain('mode 0600');
  });
});

describe('the settings file', () => {
  it('saves a provider without a key in it, and reads it back', async () => {
    writeProvider(profile, { kind: 'anthropic', model: 'claude-stub', baseUrl: 'https://api.anthropic.com' });
    const saved = await readFile(settingsFile(profile), 'utf8');
    expect(saved).not.toContain('sk-');
    expect((await stat(settingsFile(profile))).mode & 0o777).toBe(0o600);
    const read = readSettings(profile, {});
    expect(read.problem).toBeNull();
    expect(read.settings.provider).toMatchObject({ kind: 'anthropic', model: 'claude-stub' });
  });

  it('holds no key even after one is saved beside it', async () => {
    await saveProviderKey('anthropic', SECRET);
    writeProvider(profile, { kind: 'anthropic', model: 'claude-stub', baseUrl: 'https://api.anthropic.com' });
    const settingsText = await readFile(settingsFile(profile), 'utf8');
    const keyText = await readFile(keysFile(), 'utf8');
    expect(keyText).toContain(SECRET);
    expect(settingsText).not.toContain(SECRET);
    for (const entry of await readdir(profile)) {
      const bytes = await readFile(path.join(profile, entry));
      expect(bytes.includes(Buffer.from(SECRET)), `${entry} holds the key`).toBe(false);
    }
  });

  it('does not throw on a settings file somebody broke by hand', async () => {
    const { mkdir } = await import('node:fs/promises');
    await mkdir(profile, { recursive: true });
    await writeFile(settingsFile(profile), '{ not json');
    const read = readSettings(profile, {});
    expect(read.settings.provider).toBeNull();
    expect(read.problem).toContain('could not be read');
  });

  it('takes a provider from the environment, which is how a harness points at a stub', () => {
    const read = readSettings(profile, {
      KEPLER_AGENT_PROVIDER: 'local',
      KEPLER_AGENT_MODEL: 'qwen2.5-coder:1.5b',
      KEPLER_AGENT_BASE_URL: 'http://127.0.0.1:11434',
    });
    expect(read.settings.provider).toMatchObject({ kind: 'local', model: 'qwen2.5-coder:1.5b', localShape: 'ollama' });
  });

  it('says a provider with no model is a problem rather than a provider', () => {
    const read = readSettings(profile, { KEPLER_AGENT_PROVIDER: 'openai', KEPLER_AGENT_MODEL: '' });
    expect(read.settings.provider).toBeNull();
    expect(read.problem).toContain('without a model name');
  });
});

describe('the three states, as sentences', () => {
  it('says what to add and where when no provider is configured', async () => {
    const status = await agentStatus(readSettings(profile, {}), EMPTY_METER);
    expect(status.state).toBe('unconfigured');
    expect(status.sentence).toContain('no model is configured');
    expect(status.sentence).toContain('open the operations pane');
    expect(status.sentence).toContain('Every other surface works without one');
    expect(status.meter.calls).toBe(0);
  });

  it('names the missing key and the store it looked in', async () => {
    writeProvider(profile, { kind: 'openai', model: 'gpt-stub', baseUrl: 'https://api.openai.com' });
    const status = await agentStatus(readSettings(profile, {}), EMPTY_METER);
    expect(status.state).toBe('no-key');
    expect(status.sentence).toContain('openai/gpt-stub is configured');
    expect(status.sentence).toContain(keysFile());
    expect(status.sentence).toContain('which needs no key');
  });

  it('is ready with a local model and no account anywhere', async () => {
    writeProvider(profile, { kind: 'local', model: 'qwen2.5-coder:1.5b', baseUrl: 'http://127.0.0.1:11434' });
    const status = await agentStatus(readSettings(profile, {}), EMPTY_METER);
    expect(status.state).toBe('ready');
    expect(status.sentence).toContain('no key, because it runs on this machine');
  });

  it('is ready when a key is present, and goes back to unconfigured when the provider is cleared', async () => {
    writeProvider(profile, { kind: 'anthropic', model: 'claude-stub', baseUrl: 'https://api.anthropic.com' });
    await saveProviderKey('anthropic', SECRET);
    expect((await agentStatus(readSettings(profile, {}), EMPTY_METER)).state).toBe('ready');
    clearProvider(profile);
    expect((await agentStatus(readSettings(profile, {}), EMPTY_METER)).state).toBe('unconfigured');
  });
});

describe('the key cannot reach a command line or a log', () => {
  it('spawns nothing at all from any agent module', async () => {
    /**
     * The directory is walked rather than read from git, so a file added in this change is covered
     * before it is committed — a check that only sees tracked files is a check that runs too late.
     */
    const files: string[] = [];
    const walk = async (folder: string): Promise<void> => {
      for (const entry of await readdir(folder, { withFileTypes: true })) {
        const full = path.join(folder, entry.name);
        if (entry.isDirectory()) await walk(full);
        else if (entry.name.endsWith('.ts')) files.push(full);
      }
    };
    await walk('src/main/agent');
    expect(files.length).toBeGreaterThanOrEqual(8);
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      expect(text, `${file} spawns a process`).not.toMatch(/\bspawn\(|execFile\(|execSync\(|fork\(/);
      expect(text, `${file} prints`).not.toMatch(/\bconsole\.(log|error|warn|info)\(/);
    }
  });

  it('stores the key in a file the store owns, outside any repository', () => {
    const file = keysFile();
    expect(path.isAbsolute(file)).toBe(true);
    expect(file).toContain('.kepler');
  });
});
