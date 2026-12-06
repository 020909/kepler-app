/**
 * Finding a model that is already on this machine.
 *
 * Kepler's agent can run against a local Ollama server, and the gateway already knows how to speak
 * to one (`kind: 'local'`, `localShape: 'ollama'`). What was missing was the question a person asks
 * first: *is one running, and what does it have?* This file answers only that, over the server's own
 * tag list, with a deadline short enough that a stopped server is a sentence rather than a wait.
 *
 * Three answers, and the difference between them is the point:
 *
 *   detected    the tag list came back with at least one named model
 *   absent      nothing answered at the address, or the server answered with no models at all
 *   unreadable  something answered, and it was not Ollama's tag list
 *
 * `absent` is not a failure of the application: a person who has never installed Ollama is the
 * ordinary case, and the sentence names the two commands that change it. `unreadable` is the case
 * that must never be drawn as green, because a green badge over an unknown server is a lie about
 * what will answer the next turn.
 */
import { DEFAULT_BASE_URL } from '../../shared/agent.ts';

/** One model the server says it has. `size` and `modified_at` are its own, or null when it omitted them. */
export interface LocalModel {
  readonly name: string;
  readonly sizeBytes: number | null;
  readonly modifiedAt: string | null;
}

export interface OllamaProbeOptions {
  /** Defaults to the local provider's own address, so a probe and a turn ask the same server. */
  readonly baseUrl?: string;
  /** Defaults to 1500 ms: a stopped server refuses at once, and a hung one must not stall a wizard. */
  readonly timeoutMs?: number;
  /** Injected so a test never opens a socket. */
  readonly fetchImpl?: typeof fetch;
}

export type OllamaProbe =
  | {
      readonly state: 'detected';
      readonly baseUrl: string;
      readonly models: readonly LocalModel[];
      readonly sentence: string;
    }
  | { readonly state: 'absent'; readonly baseUrl: string; readonly sentence: string }
  | { readonly state: 'unreadable'; readonly baseUrl: string; readonly sentence: string };

/** The deadline a probe gets, before a person is told that nothing answered. */
export const OLLAMA_PROBE_TIMEOUT_MS = 1500;

/** Marks the probe's own deadline, so it is not confused with a refusal from the socket. */
class ProbeDeadline extends Error {
  constructor() {
    super('the probe deadline passed');
    this.name = 'ProbeDeadline';
  }
}

function address(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '');
}

function absent(baseUrl: string): OllamaProbe {
  return {
    state: 'absent',
    baseUrl,
    sentence: `nothing answered at ${baseUrl}/api/tags, so no model on this machine is connected. If Ollama is installed but not running, \`ollama serve\` starts it.`,
  };
}

function empty(baseUrl: string): OllamaProbe {
  return {
    state: 'absent',
    baseUrl,
    sentence: `Ollama answered at ${baseUrl} and has no models yet, so there is nothing to connect. \`ollama pull <model>\` downloads one, and this check finds it.`,
  };
}

function unreadable(baseUrl: string, said: string): OllamaProbe {
  return {
    state: 'unreadable',
    baseUrl,
    sentence: `something answered at ${baseUrl}/api/tags, but it was not Ollama's tag list (${said}), so no model is connected.`,
  };
}

/** A tag list is an object with a `models` array; anything else is another program's answer. */
function isTagList(body: unknown): body is { models: readonly unknown[] } {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return false;
  const models = (body as { models?: unknown }).models;
  return Array.isArray(models);
}

function parseModels(rows: readonly unknown[]): LocalModel[] {
  const byName = new Map<string, LocalModel>();
  for (const row of rows) {
    if (row === null || typeof row !== 'object' || Array.isArray(row)) continue;
    const name = (row as { name?: unknown }).name;
    if (typeof name !== 'string' || name.trim() === '') continue;
    const size = (row as { size?: unknown }).size;
    const modified = (row as { modified_at?: unknown }).modified_at;
    byName.set(name.trim(), {
      name: name.trim(),
      sizeBytes: typeof size === 'number' && Number.isFinite(size) && size >= 0 ? size : null,
      modifiedAt: typeof modified === 'string' && modified.trim() !== '' ? modified : null,
    });
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function oneLine(value: unknown): string {
  const text = value instanceof Error ? value.message : String(value);
  return text.replace(/\s+/g, ' ').trim().slice(0, 120) || 'no reason given';
}

/**
 * Ask the local server what it has.
 *
 * The race is deliberate: an injected or hostile fetch that ignores its abort signal would otherwise
 * leave the wizard waiting for ever, so the deadline is a promise of its own rather than a hope about
 * the socket.
 */
export async function probeOllama(options: OllamaProbeOptions = {}): Promise<OllamaProbe> {
  const baseUrl = address(options.baseUrl ?? DEFAULT_BASE_URL.local);
  const timeoutMs = options.timeoutMs ?? OLLAMA_PROBE_TIMEOUT_MS;
  const send = options.fetchImpl ?? fetch;
  const stop = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      stop.abort();
      reject(new ProbeDeadline());
    }, timeoutMs);
  });

  try {
    const answer = await Promise.race([
      send(`${baseUrl}/api/tags`, {
        method: 'GET',
        redirect: 'error',
        signal: stop.signal,
        headers: { accept: 'application/json' },
      }),
      deadline,
    ]);
    if (!answer.ok) return unreadable(baseUrl, `HTTP ${String(answer.status)}`);
    const body: unknown = await Promise.race([
      answer.json().catch((error: unknown) => {
        throw new Error(`the body was not JSON: ${oneLine(error)}`);
      }),
      deadline,
    ]);
    if (!isTagList(body)) return unreadable(baseUrl, 'no models array');
    const models = parseModels(body.models);
    if (models.length === 0) return empty(baseUrl);
    const names = models.map((model) => model.name).join(', ');
    return {
      state: 'detected',
      baseUrl,
      models,
      sentence: `Ollama answered at ${baseUrl} with ${String(models.length)} model${models.length === 1 ? '' : 's'}: ${names}. Nothing leaves this machine.`,
    };
  } catch (error) {
    /**
     * A deadline, a refused socket and a body that never finished are all the same answer to the
     * person in front of the wizard: nothing usable answered in time. The reason is not hidden; it
     * is in the log line the caller can print, and the sentence says what to do next.
     */
    if (error instanceof Error && !(error instanceof ProbeDeadline) && /not JSON|no models array/.test(error.message)) {
      return unreadable(baseUrl, oneLine(error));
    }
    return absent(baseUrl);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    stop.abort();
  }
}
