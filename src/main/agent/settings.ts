/**
 * Provider selection as configuration, and the status sentence that says what is missing.
 *
 * The settings live in `agent.json` beside the profile's database, and every field can be overridden
 * by an environment variable so a harness or a headless run can point the application at a stub
 * server without writing into a person's profile. Nothing here throws on a file it cannot read: a
 * settings file that somebody hand-edited into invalid JSON must leave the application starting,
 * with the operations pane saying so.
 *
 * The one sentence this module exists to produce is `status().sentence`: exactly what to add and
 * where, in the state the machine is actually in. A missing key is a message, never a mode the
 * application is stuck in.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type {
  AgentProviderWrite,
  AgentSettings,
  AgentState,
  AgentStatus,
  LocalShape,
  Price,
  ProviderKind,
  ProviderSelection,
  SessionMeter,
} from '../../shared/agent.ts';
import { DEFAULT_BASE_URL, PROVIDER_KEY_ENV, PROVIDER_KINDS, isProviderKind, keyFromEnvironment } from '../../shared/agent.ts';
import { describeProviderKey, keyStorage, storageSentence } from './keys.ts';

export { DEFAULT_BASE_URL } from '../../shared/agent.ts';

/**
 * The declared ceiling, before any consent.
 *
 * It is `numeric` and not `raw`. The previous default assumed the conversation and made the ceiling a
 * setting nobody had to think about; a person grants prose once, having seen the bytes, and the grant
 * is recorded. A default that already permits prose is a consent nobody gave.
 */
export const DEFAULT_SETTINGS: AgentSettings = { provider: null, ceiling: 'numeric', sessionTokenCap: null };

export function settingsFile(profile: string): string {
  return path.join(profile, 'agent.json');
}

function numberOrNull(value: unknown): number | null {
  const parsed = typeof value === 'string' ? Number(value) : value;
  return typeof parsed === 'number' && Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function readPrice(value: unknown): Price | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const record = value as Record<string, unknown>;
  const input = numberOrNull(record['inputPerMTok']);
  const output = numberOrNull(record['outputPerMTok']);
  if (input === null || output === null) return undefined;
  const cacheRead = numberOrNull(record['cacheReadPerMTok']);
  return {
    inputPerMTok: input,
    outputPerMTok: output,
    ...(cacheRead === null ? {} : { cacheReadPerMTok: cacheRead }),
  };
}

function readShape(value: unknown): LocalShape | undefined {
  return value === 'ollama' || value === 'openai' ? value : undefined;
}

/**
 * A provider as the file holds it, with the two fields that are actually required checked. Returns
 * the reason when it is not usable, so a status can say what is wrong instead of pretending.
 */
export function readProvider(value: unknown): { provider: ProviderSelection | null; problem: string | null } {
  if (value === null || value === undefined) return { provider: null, problem: null };
  if (typeof value !== 'object') return { provider: null, problem: 'the saved provider is not an object' };
  const record = value as Record<string, unknown>;
  const kind = record['kind'];
  if (!isProviderKind(kind)) {
    return { provider: null, problem: `the saved provider kind is "${String(kind)}", and the kinds this build speaks are ${PROVIDER_KINDS.join(', ')}` };
  }
  const model = typeof record['model'] === 'string' ? record['model'].trim() : '';
  if (model === '') return { provider: null, problem: `${kind} is configured without a model name, and a request needs one` };
  const base = typeof record['baseUrl'] === 'string' && record['baseUrl'].trim() !== '' ? record['baseUrl'].trim() : DEFAULT_BASE_URL[kind];
  const price = readPrice(record['price']);
  const shape = readShape(record['localShape']);
  return {
    provider: {
      kind,
      model,
      baseUrl: base,
      ...(kind === 'local' ? { localShape: shape ?? 'ollama' } : shape === undefined ? {} : { localShape: shape }),
      ...(price === undefined ? {} : { price }),
    },
    problem: null,
  };
}

export interface SettingsRead {
  readonly settings: AgentSettings;
  /** Why a saved file could not be used, when it could not. Never an exception: the app starts. */
  readonly problem: string | null;
}

/** The settings on disk, with the environment applied on top. Never throws. */
export function readSettings(profile: string, environment: NodeJS.ProcessEnv = process.env): SettingsRead {
  let saved: Record<string, unknown> = {};
  let problem: string | null = null;
  try {
    const text = readFileSync(settingsFile(profile), 'utf8');
    const parsed = JSON.parse(text) as unknown;
    if (typeof parsed === 'object' && parsed !== null) saved = parsed as Record<string, unknown>;
    else problem = `${settingsFile(profile)} does not hold an object, so no provider was read from it`;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    /** A file that is not there is the first launch, which is not a problem to report. */
    if (code !== 'ENOENT') problem = `${settingsFile(profile)} could not be read: ${String((error as Error).message ?? error)}`;
  }

  const envKind = environment['KEPLER_AGENT_PROVIDER'];
  const envModel = environment['KEPLER_AGENT_MODEL'];
  const envBase = environment['KEPLER_AGENT_BASE_URL'];
  const envShape = environment['KEPLER_AGENT_LOCAL_SHAPE'];
  const envIn = environment['KEPLER_AGENT_PRICE_IN'];
  const envOut = environment['KEPLER_AGENT_PRICE_OUT'];

  const candidate =
    envKind !== undefined && envKind !== ''
      ? {
          kind: envKind,
          model: envModel ?? '',
          baseUrl: envBase ?? '',
          localShape: envShape,
          price: {
            inputPerMTok: envIn === undefined ? undefined : Number(envIn),
            outputPerMTok: envOut === undefined ? undefined : Number(envOut),
          },
        }
      : saved['provider'];

  const { provider, problem: providerProblem } = readProvider(candidate);
  const ceiling = saved['ceiling'];
  const cap = numberOrNull(saved['sessionTokenCap']);
  return {
    settings: {
      provider,
      ceiling: ceiling === 'numeric' || ceiling === 'redacted' || ceiling === 'raw' ? ceiling : DEFAULT_SETTINGS.ceiling,
      sessionTokenCap: cap,
    },
    problem: problem ?? providerProblem,
  };
}

/** Writes the provider selection. Merges, so a ceiling set earlier is not lost by a provider change. */
export function writeProvider(profile: string, write: AgentProviderWrite): AgentSettings {
  if (!isProviderKind(write.kind)) {
    throw new Error(`"${String(write.kind)}" is not a provider this build speaks; the three are anthropic, openai and local`);
  }
  const model = typeof write.model === 'string' ? write.model.trim() : '';
  if (model === '') throw new Error('a provider needs a model name, and this one is empty');
  const baseUrl = typeof write.baseUrl === 'string' && write.baseUrl.trim() !== '' ? write.baseUrl.trim() : DEFAULT_BASE_URL[write.kind];
  const price = readPrice(write.price);
  const shape = readShape(write.localShape);
  const provider: ProviderSelection = {
    kind: write.kind,
    model,
    baseUrl,
    ...(write.kind === 'local' ? { localShape: shape ?? 'ollama' } : {}),
    ...(price === undefined ? {} : { price }),
  };
  const current = readSettings(profile).settings;
  const next: AgentSettings = {
    provider,
    ceiling: write.ceiling ?? current.ceiling,
    sessionTokenCap: write.sessionTokenCap === undefined ? current.sessionTokenCap : write.sessionTokenCap,
  };
  mkdirSync(path.dirname(settingsFile(profile)), { recursive: true });
  writeFileSync(settingsFile(profile), `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
  return next;
}

/** Removes the provider selection, which is how a person goes back to no account at all. */
export function clearProvider(profile: string): AgentSettings {
  const current = readSettings(profile).settings;
  const next: AgentSettings = { ...current, provider: null };
  mkdirSync(path.dirname(settingsFile(profile)), { recursive: true });
  writeFileSync(settingsFile(profile), `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
  return next;
}

const UNCONFIGURED =
  'no model is configured: open the operations pane and add one — an Anthropic key, any OpenAI-compatible endpoint, NVIDIA NIM, or a model on this machine that needs no account. Every other surface works without one.';

function needsKey(kind: ProviderKind): boolean {
  return kind !== 'local';
}

/**
 * The status the pane renders, from the settings and the key store. The sentence is the product in
 * this state: it names what is missing, what to add, and where it goes.
 */
export async function agentStatus(
  read: SettingsRead,
  meter: SessionMeter,
  providerOverride?: ProviderSelection | null,
): Promise<AgentStatus> {
  const provider = providerOverride === undefined ? read.settings.provider : providerOverride;
  const base = {
    provider,
    storage: storageSentence(),
    ceiling: read.settings.ceiling,
    sessionTokenCap: read.settings.sessionTokenCap,
    meter,
  };

  if (provider === null) {
    const sentence = read.problem === null ? UNCONFIGURED : `${read.problem}. ${UNCONFIGURED}`;
    return { ...base, state: 'unconfigured', key: { present: false, source: null }, sentence };
  }

  let key: { readonly present: boolean; readonly source: 'keychain' | 'file' | 'environment' | null };
  try {
    key = await describeProviderKey(provider.kind);
  } catch (error) {
    /**
     * A store that cannot be read is a sentence, not a thrown status: a key file another account can
     * read is a refusal a person has to see, and an exception here would leave the pane blank.
     */
    return {
      ...base,
      state: 'no-key',
      key: { present: false, source: null },
      sentence: `${provider.kind}/${provider.model} is configured and its key could not be read: ${String((error as Error).message ?? error)}`,
    };
  }
  if (needsKey(provider.kind) && !key.present) {
    if (keyFromEnvironment(provider.kind)) {
      /** No field exists for this kind, so the sentence says where the key has to come from. */
      const name = PROVIDER_KEY_ENV[provider.kind].join(' or ');
      return {
        ...base,
        state: 'no-key',
        key,
        sentence: `${provider.kind}/${provider.model} is configured and ${name} is not set in this process’s environment. There is no field for it in this pane on purpose: the key is read where it is used and stored nowhere. Export ${name} and start Kepler from that shell; or switch the pane to a model on this machine, which needs no key.`,
      };
    }
    const where =
      provider.kind === 'anthropic'
        ? 'an Anthropic key'
        : provider.kind === 'nim'
          ? 'an NVIDIA NIM key'
          : 'an OpenAI-compatible key';
    return {
      ...base,
      state: 'no-key',
      key,
      sentence: `${provider.kind}/${provider.model} is configured and ${where} is missing: paste it into the operations pane, where it goes into ${keyStorage().location}; or switch the pane to a model on this machine, which needs no key.`,
    };
  }

  const source =
    key.source === 'keychain'
      ? 'a key in this Mac’s login keychain'
      : key.source === 'file'
        ? `a key in ${keyStorage().location}`
        : key.source === 'environment'
          ? keyFromEnvironment(provider.kind)
            ? `the key this machine carries in ${PROVIDER_KEY_ENV[provider.kind].join(' or ')}`
            : 'a key from this process’s environment'
          : 'no key, because it runs on this machine';
  return {
    ...base,
    state: 'ready',
    key,
    sentence: `${provider.kind}/${provider.model} · ${source} · every turn is classified and recorded in the ledger as it leaves`,
  };
}

export function stateOf(status: AgentStatus): AgentState {
  return status.state;
}
