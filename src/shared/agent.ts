/**
 * The agent's vocabulary: what a provider is, what a turn returns, and what a turn costs.
 *
 * Four providers speak three shapes, and everything above this file is written against one
 * interface: `complete(messages, tools, options)` in, `{text, toolCalls, usage}` out. A provider is
 * a value in a settings file rather than a branch in the application, so a person can point Kepler
 * at Anthropic, at any OpenAI-compatible gateway, at NVIDIA NIM, or at a model running on this
 * machine with no account anywhere.
 *
 * Two rules are structural here rather than documented above the code:
 *
 * - **A price this build does not hold is `null`, never zero.** A zero cost reads as "this was
 *   free", which is a claim about somebody's money. Local inference genuinely is free and says so;
 *   a hosted model with no configured rate says `unknown` and names the setting to fill in.
 * - **An absence is a value.** `AgentStatus.state` is `unconfigured`, `no-key`, `ready` or
 *   `unreachable`, and the sentence that comes with it names exactly what to add and where. There is
 *   no state in which the application is stuck: every typed surface works in all four.
 */

/**
 * The shapes this build speaks. `local` covers Ollama's own API and llama.cpp's OpenAI one; `nim`
 * speaks OpenAI's shape at NVIDIA's endpoint. Its key is stored in the login keychain like every
 * other hosted key; `NVIDIA_NIM_API_KEY` remains a headless fallback, not the only route.
 */
export type ProviderKind = 'anthropic' | 'openai' | 'openrouter' | 'gemini' | 'nim' | 'local';

/** K31 (M5): OpenRouter and Gemini speak the OpenAI shape, so they ride the same wire. */
export const PROVIDER_KINDS: readonly ProviderKind[] = ['anthropic', 'openai', 'openrouter', 'gemini', 'nim', 'local'];

/** The address each provider is reached at when nobody named another. */
export const DEFAULT_BASE_URL: Readonly<Record<ProviderKind, string>> = {
  anthropic: 'https://api.anthropic.com',
  openai: 'https://api.openai.com',
  openrouter: 'https://openrouter.ai/api',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai',
  nim: 'https://integrate.api.nvidia.com',
  local: 'http://127.0.0.1:11434',
};

/** What each provider is called in a pane, which is a product name rather than a wire name. */
export const PROVIDER_LABELS: Readonly<Record<ProviderKind, string>> = {
  anthropic: 'Anthropic',
  openai: 'OpenAI-compatible',
  openrouter: 'OpenRouter',
  gemini: 'Google Gemini',
  nim: 'NVIDIA NIM',
  local: 'On this machine',
};

/**
 * The model a preset names, where a provider is one preset rather than a form.
 *
 * NIM is a preset because its key is the machine's, so it names its model too: a person choosing
 * NVIDIA NIM is choosing the account's model as well, and the field is prefilled rather than empty.
 * It is still editable, because the catalogue can change under us and a name is not a lock.
 */
export const PRESET_MODEL: Readonly<Partial<Record<ProviderKind, string>>> = {
  nim: 'z-ai/glm-5.3-flash',
  gemini: 'gemini-2.5-flash',
};

/** LM Studio: a local server that speaks the OpenAI shape on its own port (K31, M5). */
export const LM_STUDIO_BASE_URL = 'http://127.0.0.1:1234';

/** The variables a key may arrive in, tried in order. `local` has none because it needs none. */
export const PROVIDER_KEY_ENV: Readonly<Record<ProviderKind, readonly string[]>> = {
  anthropic: ['ANTHROPIC_API_KEY', 'KEPLER_ANTHROPIC_KEY'],
  openai: ['OPENAI_API_KEY', 'KEPLER_OPENAI_KEY'],
  openrouter: ['OPENROUTER_API_KEY'],
  gemini: ['GEMINI_API_KEY'],
  nim: ['NVIDIA_NIM_API_KEY'],
  local: [],
};

/**
 * Whether a provider's key comes only from this process's environment.
 *
 * None does, now that the operation pane is the only conversation: NVIDIA NIM's key lives in the
 * login keychain like every other hosted key, because a person using a windowed application cannot
 * export a variable into it. The environment names remain a fallback `readKey` tries after the
 * keychain, so a headless run can still be given one without a store.
 */
export function keyFromEnvironment(_kind: ProviderKind): boolean {
  return false;
}

/**
 * Whether a provider needs a cloud key, which is what makes it unavailable in this beta.
 *
 * `local` is a model on this machine and needs no account anywhere; the other three are hosted and
 * cannot answer a turn without a key this build does not ship. The picker and
 * `tests/coming-soon.test.tsx` both read this rather than listing the three kinds again, so a new
 * hosted provider is labelled by existing rather than by somebody remembering to label it.
 */
export function isCloudProvider(kind: ProviderKind): boolean {
  return kind !== 'local';
}

/** Ollama has its own API; llama.cpp, vLLM and most gateways speak OpenAI's. */
export type LocalShape = 'ollama' | 'openai';

export interface ProviderSelection {
  readonly kind: ProviderKind;
  readonly model: string;
  /** The root of the API, without a version path: `https://api.anthropic.com`, `http://127.0.0.1:11434`. */
  readonly baseUrl: string;
  /** Which of the two local APIs to speak. Absent for a hosted provider. */
  readonly localShape?: LocalShape;
  /** What the provider charges, when a person has said. Absent means the meter says unknown. */
  readonly price?: Price;
}

/** Dollars per million tokens, as a provider publishes them. */
export interface Price {
  readonly inputPerMTok: number;
  readonly outputPerMTok: number;
  /** A cached read is cheaper on both hosted providers; absent means it prices as a fresh read. */
  readonly cacheReadPerMTok?: number;
}

export interface AgentSettings {
  /** Null on a machine nobody has configured, which is the state this build is designed for. */
  readonly provider: ProviderSelection | null;
  /**
   * The highest class of payload this profile will send. The agent's medium is prose, so the default
   * is `raw`; every turn is still classified and recorded, and a person can lower the ceiling.
   */
  readonly ceiling: 'numeric' | 'redacted' | 'raw';
  /**
   * Tokens this session may spend, or null for no cap. Session rather than day because the meter is
   * a session's: a cap the meter cannot measure would be a promise nobody can check.
   */
  readonly sessionTokenCap: number | null;
}

export type AgentMessageRole = 'system' | 'user' | 'assistant' | 'tool';

export interface AgentToolCall {
  /** The provider's own id for the call, so a tool result can be joined back to it. */
  readonly id: string;
  readonly name: string;
  /** The arguments exactly as the provider sent them: JSON text, which may be malformed. */
  readonly arguments: string;
}

export interface AgentMessage {
  readonly role: AgentMessageRole;
  readonly content: string;
  /** On an assistant message: the calls it asked for. */
  readonly toolCalls?: readonly AgentToolCall[];
  /** On a tool message: the call this answers. */
  readonly toolCallId?: string;
}

export interface AgentTool {
  readonly name: string;
  readonly description: string;
  /** JSON Schema for the arguments. */
  readonly inputSchema: Record<string, unknown>;
}

export interface CompleteOptions {
  readonly model?: string;
  /**
   * Aborts the request itself, not just the caller's wait for it.
   *
   * A stop that leaves a socket open and a token bill running is not a stop, so the signal reaches
   * `fetch` through the egress gate: the connection closes, the provider's meter stops, and the
   * refusal says the turn was cancelled rather than that it failed.
   */
  readonly signal?: AbortSignal;
  readonly maxTokens?: number;
  readonly temperature?: number;
  readonly timeoutMs?: number;
  /** How many times a 429, a 5xx or a dropped connection is retried before the refusal is final. */
  readonly retries?: number;
}

export interface Usage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number | null;
  /** True when the numbers are our own estimate because the provider reported none. */
  readonly estimated: boolean;
}

/**
 * A cost, or the reason there isn't one. `micros` is an integer count of millionths of a dollar so
 * that a session total is exact addition rather than drifting floating point.
 */
export interface Money {
  readonly micros: number | null;
  readonly state: 'known' | 'unknown';
  /** Why it is unknown, when it is. One sentence, naming what to fill in. */
  readonly note: string | null;
}

export type StopReason = 'end' | 'tool-use' | 'length' | 'other';

export interface CompleteResult {
  readonly text: string;
  readonly toolCalls: readonly AgentToolCall[];
  /** What a thinking model wrote before it answered, when the provider separates the two. */
  readonly thinking?: string;
  /** Fields the provider filled in that this build does not read, by name. */
  readonly unread?: readonly string[];
  readonly usage: Usage;
  readonly stopReason: StopReason;
  readonly provider: ProviderSelection;
  readonly cost: Money;
  /** Wall clock for the turn as the caller waited for it. */
  readonly ms: number;
  /** How many requests it took, so a retry is visible rather than invisible. */
  readonly attempts: number;
}

/** Every way a turn can end without an answer. Each has a sentence a loop can act on. */
export type AgentRefusalCode =
  | 'unconfigured'
  | 'no-key'
  | 'insecure-endpoint'
  | 'above-ceiling'
  | 'unauthorized'
  | 'rate-limited'
  | 'timeout'
  | 'stream-broken'
  | 'malformed-tool-call'
  | 'unreachable'
  | 'bad-request'
  | 'budget';

export interface AgentRefusalView {
  readonly code: AgentRefusalCode;
  readonly sentence: string;
  /** The tool whose call was malformed, so a loop can name it when it asks again. */
  readonly tool?: string;
  /** How long the provider asked us to wait, when it said. */
  readonly retryAfterMs?: number;
  /** Whatever arrived before a stream died, so a pane does not throw away what it showed. */
  readonly partial?: string;
}

export type AgentTurnResult =
  | { readonly ok: true; readonly result: CompleteResult }
  | { readonly ok: false; readonly refusal: AgentRefusalView };

/** What one turn cost, and what the session has cost, which is what the pane shows. */
export interface SessionMeter {
  readonly calls: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  /** The sum over the calls whose price was known: never a total that silently counts unknown as 0. */
  readonly knownMicros: number;
  readonly unknownCalls: number;
  readonly startedAt: string;
}

export type KeySource = 'keychain' | 'file' | 'environment';

export interface KeyStatus {
  readonly present: boolean;
  readonly source: KeySource | null;
}

export type AgentState = 'unconfigured' | 'no-key' | 'ready' | 'unreachable';

export interface AgentStatus {
  readonly state: AgentState;
  readonly provider: ProviderSelection | null;
  readonly key: KeyStatus;
  /** Where a key goes when it is saved, in the words the pane prints. */
  readonly storage: string;
  /** Exactly what to add and where, in one sentence. Never empty. */
  readonly sentence: string;
  readonly ceiling: 'numeric' | 'redacted' | 'raw';
  readonly sessionTokenCap: number | null;
  readonly meter: SessionMeter;
}

export interface AgentTurnRequest {
  readonly prompt: string;
  /** The conversation so far, oldest first. The pane keeps it; main holds no thread of its own. */
  readonly history?: readonly AgentMessage[];
  /** Approximate budget for the answer, so a person can price a turn before it costs one. */
  readonly maxTokens?: number;
}

export interface AgentProviderWrite {
  readonly kind: ProviderKind;
  readonly model: string;
  readonly baseUrl: string;
  readonly localShape?: LocalShape;
  readonly price?: Price;
  readonly ceiling?: 'numeric' | 'redacted' | 'raw';
  readonly sessionTokenCap?: number | null;
}

/* ----------------------------------------------------------------------------------------- *
 * Money and tokens, from explicit parts.
 *
 * Every number below is formatted from parts with `toFixed`, never through `toLocaleString`: a
 * cost that reads `0,0042 $` on one laptop and `$0.0042` on another is a machine-dependent bug in a
 * screenshot, and this build has been bitten by the ambient locale once already.
 * ----------------------------------------------------------------------------------------- */

const ZERO: Money = { micros: 0, state: 'known', note: null };

/** Local inference on this machine costs nothing, and the meter says so rather than staying silent. */
export function freeMoney(): Money {
  return ZERO;
}

export function microsPerMTok(dollarsPerMTok: number): number {
  return Math.round(dollarsPerMTok * 1_000_000);
}

/** What a usage costs at a price, or the reason the cost is not known. */
export function costOf(usage: Usage, price: Price | undefined, model: string): Money {
  if (price === undefined) {
    return {
      micros: null,
      state: 'unknown',
      note: `no price is recorded for ${model}, and this build will not guess one; set a rate in the agent pane and the meter will count it`,
    };
  }
  const inputMicros = microsPerMTok(price.inputPerMTok);
  const outputMicros = microsPerMTok(price.outputPerMTok);
  const cacheRead = usage.cacheReadTokens ?? 0;
  const cacheMicros =
    cacheRead === 0
      ? 0
      : microsPerMTok(price.cacheReadPerMTok ?? price.inputPerMTok);
  const gross = Math.round((usage.inputTokens * inputMicros) / 1_000_000);
  const written = Math.round((usage.outputTokens * outputMicros) / 1_000_000);
  const cached = Math.round((cacheRead * cacheMicros) / 1_000_000);
  return { micros: gross + written + cached, state: 'known', note: null };
}

/** `$0.0042`, or `$1.2000`, padded so a column of them does not shift. */
export function formatMicros(micros: number): string {
  const dollars = micros / 1_000_000;
  const places = micros < 10_000 ? 4 : 2;
  return `$${dollars.toFixed(places)}`;
}

export function describeMoney(money: Money): string {
  if (money.state === 'unknown' || money.micros === null) return 'cost unknown';
  if (money.micros === 0) return 'no cost: this model runs on this machine';
  return formatMicros(money.micros);
}

/** A count with thousands separators, from parts, so it reads the same in every locale. */
export function formatCount(value: number): string {
  return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * Roughly what a payload will cost to send, before it is sent. Four characters to the token is the
 * rule of thumb every provider publishes and it is labelled an estimate everywhere it appears.
 */
export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

export function estimateRequestTokens(messages: readonly AgentMessage[], tools: readonly AgentTool[] = []): number {
  const body = messages.map((message) => message.content).join('\n');
  const schema = tools.map((tool) => `${tool.name}${tool.description}${JSON.stringify(tool.inputSchema)}`).join('\n');
  return estimateTokens(body) + estimateTokens(schema);
}

/** What a turn would cost, from an estimate, and the sentence that says it is one. */
export function estimateCost(inputTokens: number, maxOutputTokens: number, price: Price | undefined): Money {
  const usage: Usage = { inputTokens, outputTokens: maxOutputTokens, cacheReadTokens: null, estimated: true };
  return costOf(usage, price, 'this model');
}

export const EMPTY_METER: SessionMeter = {
  calls: 0,
  inputTokens: 0,
  outputTokens: 0,
  knownMicros: 0,
  unknownCalls: 0,
  startedAt: '1970-01-01T00:00:00.000Z',
};

/** Adds a turn to the session's running total. Unknown costs are counted, never added as zero. */
export function meterWith(meter: SessionMeter, usage: Usage, cost: Money): SessionMeter {
  return {
    calls: meter.calls + 1,
    inputTokens: meter.inputTokens + usage.inputTokens,
    outputTokens: meter.outputTokens + usage.outputTokens,
    knownMicros: meter.knownMicros + (cost.state === 'known' ? (cost.micros ?? 0) : 0),
    unknownCalls: meter.unknownCalls + (cost.state === 'known' ? 0 : 1),
    startedAt: meter.startedAt,
  };
}

/** The meter as a person reads it: calls, tokens, money, and how many calls it could not price. */
export function describeMeter(meter: SessionMeter): string {
  if (meter.calls === 0) return 'no turn yet this session';
  const calls = `${formatCount(meter.calls)} ${meter.calls === 1 ? 'call' : 'calls'}`;
  const tokens = `${formatCount(meter.inputTokens)} in · ${formatCount(meter.outputTokens)} out`;
  const money = meter.knownMicros === 0 && meter.unknownCalls > 0 ? 'no priced call' : formatMicros(meter.knownMicros);
  const unpriced = meter.unknownCalls === 0 ? '' : ` · ${formatCount(meter.unknownCalls)} unpriced`;
  return `${calls} · ${tokens} · ${money}${unpriced}`;
}

/** A base URL is HTTPS, or it is this machine. A key over plaintext to a stranger is not a request. */
export function endpointRefusal(baseUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    return `"${baseUrl}" is not a URL, so no request can be made to it`;
  }
  if (url.protocol === 'https:') return null;
  if (url.protocol !== 'http:') return `${baseUrl} is ${url.protocol.replace(':', '')}, and this build speaks http and https only`;
  const loopback = url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.hostname === '[::1]' || url.hostname === '::1';
  if (loopback) return null;
  return `${url.host} would receive your key over plain HTTP; this build will only send a key to an https address or to this machine`;
}

/** The account a key is filed under, which is the provider kind and nothing else. */
export function keyAccount(kind: ProviderKind): string {
  return kind;
}

export function isProviderKind(value: unknown): value is ProviderKind {
  return typeof value === 'string' && (PROVIDER_KINDS as readonly string[]).includes(value);
}
