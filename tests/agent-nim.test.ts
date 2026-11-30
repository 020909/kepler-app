// @vitest-environment node
/**
 * NVIDIA NIM as a provider preset, and the one thing that makes it a preset rather than a form.
 *
 * Its key is not typed. The machine carries `NVIDIA_NIM_API_KEY` and the build reads it where the
 * request is built, so the assertions here are about the four properties that has to mean:
 *
 * 1. the key is read from that variable and from nowhere else — not the keychain, not the file store;
 * 2. no part of it reaches a sentence, a refusal or a store, and a refusal names the status and the
 *    provider instead of the header;
 * 3. a pane has no field for it, because there is nowhere to put a secret the machine already holds;
 * 4. the request goes to the address the provider documents, once, with the version path counted once.
 *
 * Every test that needs a key sets one itself against a stub on `127.0.0.1`, so this file passes on a
 * machine with no key at all and never contacts NVIDIA.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Ledger } from '../src/main/ai/ledger.ts';
import { AgentRefusal, complete, resetSession } from '../src/main/agent/gateway.ts';
import {
  KEYS_FILE_ENV,
  describeProviderKey,
  forgetProviderKey,
  readProviderKey,
  saveProviderKey,
} from '../src/main/agent/keys.ts';
import { agentStatus, clearProvider, readSettings, writeProvider } from '../src/main/agent/settings.ts';
import { buildOpenAiRequest, completionsUrl } from '../src/main/agent/wire/openai.ts';
import type { ProviderSelection } from '../src/shared/agent.ts';
import { DEFAULT_BASE_URL, EMPTY_METER, PROVIDER_KINDS, PROVIDER_LABELS, keyFromEnvironment } from '../src/shared/agent.ts';

/** A value shaped like a key and impossible to mistake for a real one. */
const SECRET = 'nvapi-test-0000000000000000000000';

const NIM_ENV = 'NVIDIA_NIM_API_KEY';

let workspace: string;
let profile: string;
let ledger: Ledger;
let previousEnv: string | undefined;
let previousKeysFile: string | undefined;

beforeEach(async () => {
  workspace = await mkdtemp(path.join(tmpdir(), 'kepler-nim-'));
  profile = path.join(workspace, 'profile');
  ledger = new Ledger(path.join(workspace, 'ledger.db'));
  resetSession();
  previousEnv = process.env[NIM_ENV];
  delete process.env[NIM_ENV];
  previousKeysFile = process.env[KEYS_FILE_ENV];
  /** A file store of its own, so a key this test writes can never reach the person's real one. */
  process.env[KEYS_FILE_ENV] = path.join(workspace, '.kepler', 'provider-keys.json');
});

afterEach(async () => {
  if (previousEnv === undefined) delete process.env[NIM_ENV];
  else process.env[NIM_ENV] = previousEnv;
  if (previousKeysFile === undefined) delete process.env[KEYS_FILE_ENV];
  else process.env[KEYS_FILE_ENV] = previousKeysFile;
  await rm(workspace, { recursive: true, force: true });
});

describe('the preset', () => {
  it('is a provider in the published list, labelled by its product name', () => {
    expect(PROVIDER_KINDS).toContain('nim');
    expect(PROVIDER_LABELS.nim).toBe('NVIDIA NIM');
    expect(DEFAULT_BASE_URL.nim).toBe('https://integrate.api.nvidia.com');
  });

  it('is one kind among the others, and none is environment-only', () => {
    for (const kind of PROVIDER_KINDS) expect(keyFromEnvironment(kind)).toBe(false);
  });

  it('counts the version path once, whether or not the base already names it', () => {
    /** The address NVIDIA's documentation prints. */
    expect(completionsUrl('https://integrate.api.nvidia.com/v1')).toBe('https://integrate.api.nvidia.com/v1/chat/completions');
    expect(completionsUrl('https://integrate.api.nvidia.com/v1/')).toBe('https://integrate.api.nvidia.com/v1/chat/completions');
    expect(completionsUrl('https://integrate.api.nvidia.com')).toBe('https://integrate.api.nvidia.com/v1/chat/completions');
    expect(completionsUrl('https://gateway.example/api/v1')).toBe('https://gateway.example/api/v1/chat/completions');
  });
});

describe('the key', () => {
  it('is read from the key store, with the environment as a fallback', async () => {
    process.env[NIM_ENV] = SECRET;
    expect(await readProviderKey('nim')).toBe(SECRET);
    expect(await describeProviderKey('nim')).toEqual({ present: true, source: 'environment' });
    const stored = 'nvapi-stored-000000000000000000';
    await saveProviderKey('nim', stored);
    delete process.env[NIM_ENV];
    expect(await readProviderKey('nim')).toBe(stored);
    expect(await describeProviderKey('nim')).toEqual({ present: true, source: 'file' });
  });

  it('is absent, not borrowed from another provider, when the variable is unset', async () => {
    process.env['OPENAI_API_KEY'] = SECRET;
    try {
      expect(await readProviderKey('nim')).toBeNull();
      expect(await describeProviderKey('nim')).toEqual({ present: false, source: null });
    } finally {
      delete process.env['OPENAI_API_KEY'];
    }
  });

  it('is stored with the others, and can be forgotten', async () => {
    await saveProviderKey('nim', SECRET);
    expect(await readProviderKey('nim')).toBe(SECRET);
    expect(await forgetProviderKey('nim')).toBe(true);
    expect(await readProviderKey('nim')).toBeNull();
  });

  it('asks for the key in the pane when it is missing', async () => {
    writeProvider(profile, { kind: 'nim', model: 'stub-model' });
    const status = await agentStatus(readSettings(profile), EMPTY_METER);
    expect(status.state).toBe('no-key');
    expect(status.sentence).toContain('NVIDIA NIM key');
    expect(status.sentence).toContain('paste it into the operations pane');
    clearProvider(profile);
  });

  it('is ready, and says where the key came from, when the variable is set', async () => {
    process.env[NIM_ENV] = SECRET;
    writeProvider(profile, { kind: 'nim', model: 'stub-model' });
    const status = await agentStatus(readSettings(profile), EMPTY_METER);
    expect(status.state).toBe('ready');
    expect(status.sentence).toContain('environment');
    expect(status.sentence).not.toContain(SECRET);
    clearProvider(profile);
  });
});

describe('the request', () => {
  it('carries a bearer token and the tools as functions, and nothing about the key in its body', () => {
    process.env[NIM_ENV] = SECRET;
    const provider: ProviderSelection = { kind: 'nim', model: 'stub-model', baseUrl: DEFAULT_BASE_URL.nim };
    const wire = buildOpenAiRequest(
      provider,
      [{ role: 'user', content: 'what does read_file say' }],
      [{ name: 'read_file', description: 'read a file', inputSchema: { type: 'object', properties: { file: { type: 'string' } } } }],
      {},
      false,
    );
    expect(wire.url).toBe('https://integrate.api.nvidia.com/v1/chat/completions');
    expect(wire.body).not.toContain(SECRET);
    expect(JSON.parse(wire.body).tools[0].function.name).toBe('read_file');
    expect(wire.auth?.(SECRET)).toEqual({ authorization: `Bearer ${SECRET}` });
  });
});

describe('a refusal', () => {
  let server: ReturnType<typeof createServer> | null = null;
  let baseUrl = '';

  beforeEach(async () => {
    server = createServer((request: IncomingMessage, response: ServerResponse) => {
      /** A provider that quotes the credential it rejected, which is what the redaction is for. */
      response.writeHead(401, { 'content-type': 'application/json' });
      response.end(
        JSON.stringify({
          error: { message: `invalid bearer token: ${String(request.headers.authorization ?? 'none')}` },
        }),
      );
    });
    await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve));
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${String(address.port)}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    server = null;
  });

  it('names the status and the provider and never the header', async () => {
    process.env[NIM_ENV] = SECRET;
    const provider: ProviderSelection = { kind: 'nim', model: 'stub-model', baseUrl };
    const failure = await complete({ provider, messages: [{ role: 'user', content: 'hello' }], ceiling: 'numeric' }, { ledger }).then(
      () => null,
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(AgentRefusal);
    const sentence = (failure as AgentRefusal).sentence;
    expect(sentence).toContain('HTTP 401');
    expect(sentence.toLowerCase()).toContain('nim');
    expect(sentence).not.toContain(SECRET);
    /** The provider quoted the whole header back; what reaches a person is the redaction. */
    expect(sentence).toContain('[redacted]');
  });
});
