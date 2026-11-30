#!/usr/bin/env node
/**
 * Ask NVIDIA's catalogue what it serves, then ask a model to call a tool and read the answer.
 *
 *   node scripts/nim-probe.mjs                      # the whole probe, against the named model
 *   node scripts/nim-probe.mjs --models             # the catalogue only
 *   node scripts/nim-probe.mjs --model <id>         # one model, by the id the catalogue prints
 *   node scripts/nim-probe.mjs --out probe.json     # where the record goes
 *
 * The point of this file is one question that a model's own documentation cannot answer: does the
 * account's endpoint return a well-formed tool call for *this* key today. A chat model that cannot
 * call a tool is a chat window, and no amount of benchmark score changes that.
 *
 * **The key is read once, from `NVIDIA_NIM_API_KEY`, and never leaves this file's one header.** It is
 * not written to the record, not printed, not put in an argv, and any body that comes back is
 * scrubbed of it before it reaches stdout — a provider that quotes a credential back is not rare.
 * A run with no key refuses with a sentence and makes no request at all.
 */
import { writeFile } from 'node:fs/promises';
import path from 'node:path';

const BASE = 'https://integrate.api.nvidia.com';
const KEY_ENV = 'NVIDIA_NIM_API_KEY';
/** What the product's preset names, which is what the first probe tries. */
const PRESET_MODEL = 'z-ai/glm-5.3-flash';

const arg = (name, fallback) => {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 || process.argv[index + 1] === undefined ? fallback : process.argv[index + 1];
};
const flag = (name) => process.argv.includes(`--${name}`);

const secret = (process.env[KEY_ENV] ?? '').trim();
if (secret === '') {
  console.error(`nim-probe: ${KEY_ENV} is not set in this process's environment, so no request was made.`);
  console.error(`nim-probe: set it in the shell that starts this command — not in a file, not in an argument.`);
  process.exit(2);
}

/** Anything printed goes through this, so a provider that echoes a credential cannot leak it. */
const scrub = (text) => String(text).split(secret).join('[redacted]');
const say = (line) => console.log(scrub(line));

function refusal(response, body) {
  return `${response.status} ${response.statusText} — ${body.slice(0, 300)}`;
}

async function call(url, init) {
  const started = Date.now();
  const response = await fetch(url, init);
  const text = await response.text();
  return { response, text, ms: Date.now() - started };
}

async function catalogue() {
  const { response, text, ms } = await call(`${BASE}/v1/models`, {
    headers: { authorization: `Bearer ${secret}` },
  });
  if (!response.ok) return { ok: false, status: response.status, sentence: refusal(response, text), ms };
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, status: response.status, sentence: `200 with a body that is not JSON: ${text.slice(0, 200)}`, ms };
  }
  const rows = Array.isArray(parsed.data) ? parsed.data : [];
  const ids = rows.map((row) => String(row.id ?? '')).filter((id) => id !== '');
  return { ok: true, status: response.status, ms, count: ids.length, ids };
}

const READ_FILE = {
  type: 'function',
  function: {
    name: 'read_file',
    description: 'Read a file in the open folder as numbered lines.',
    parameters: {
      type: 'object',
      properties: { file: { type: 'string', description: 'Project relative path, for example package.json' } },
      required: ['file'],
    },
  },
};

const PROMPT = 'Read the file package.json with the read_file tool, then say in one sentence what the "name" field is.';

/**
 * One tool-calling round trip, and the shape of what came back.
 *
 * `wellFormed` is the assertion this file exists for: a `tool_calls` array whose first entry names
 * `read_file` and whose `arguments` parses into an object carrying `file`. A provider that answers in
 * prose, or calls a tool it was not given, or sends arguments that are not JSON, fails here and the
 * record says exactly how.
 */
async function probeToolCall(model, { stream = false, maxTokens = 512 } = {}) {
  const body = {
    model,
    messages: [
      { role: 'system', content: 'You are a coding agent. Use the tools you are given.' },
      { role: 'user', content: PROMPT },
    ],
    tools: [READ_FILE],
    tool_choice: 'auto',
    max_tokens: maxTokens,
    temperature: 0.2,
    stream,
  };
  const { response, text, ms } = await call(`${BASE}/v1/chat/completions`, {
    method: 'POST',
    headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    return { ok: false, model, status: response.status, ms, sentence: refusal(response, text), stream };
  }

  if (stream) return readStream(text, { model, ms });

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, model, status: response.status, ms, stream, sentence: `200 with a body that is not JSON: ${text.slice(0, 200)}` };
  }
  if (parsed.error !== undefined) {
    return { ok: false, model, status: response.status, ms, stream, sentence: `200 carrying an error: ${String(parsed.error.message ?? parsed.error)}` };
  }
  const choice = (Array.isArray(parsed.choices) ? parsed.choices[0] : undefined) ?? {};
  const message = choice.message ?? {};
  const calls = Array.isArray(message.tool_calls) ? message.tool_calls : [];
  const usage = parsed.usage ?? {};
  const first = calls[0];
  let args = null;
  let argumentsParseable = false;
  if (first !== undefined) {
    const raw = first.function?.arguments;
    if (typeof raw === 'string') {
      try {
        args = JSON.parse(raw);
        argumentsParseable = typeof args === 'object' && args !== null && !Array.isArray(args);
      } catch {
        argumentsParseable = false;
      }
    } else if (typeof raw === 'object' && raw !== null) {
      args = raw;
      argumentsParseable = true;
    }
  }
  const name = first?.function?.name ?? null;
  const wellFormed =
    calls.length > 0 &&
    name === 'read_file' &&
    argumentsParseable &&
    typeof args?.file === 'string' &&
    args.file.trim() !== '';
  const completion = Number(usage.completion_tokens ?? 0);
  return {
    ok: true,
    model,
    stream,
    status: response.status,
    ms,
    finishReason: choice.finish_reason ?? null,
    usage: {
      promptTokens: usage.prompt_tokens ?? null,
      completionTokens: usage.completion_tokens ?? null,
    },
    tokensPerSecond: completion > 0 && ms > 0 ? Math.round((completion / (ms / 1000)) * 10) / 10 : null,
    callCount: calls.length,
    toolName: name,
    argumentsParseable,
    arguments: scrub(JSON.stringify(args)),
    text: scrub(typeof message.content === 'string' ? message.content : ''),
    /** The exact shape, cut short, so a failure can be read rather than guessed at. */
    rawShape: scrub(JSON.stringify({ finish_reason: choice.finish_reason, tool_calls: calls }).slice(0, 900)),
    wellFormed,
  };
}

/**
 * The streamed shape, read the way the gateway reads it: `data: {...}` events, tool-call arguments in
 * fragments addressed by `index`, and `[DONE]` as the only thing that says the stream finished.
 */
function readStream(text, identity) {
  const calls = new Map();
  let text_ = '';
  let finished = false;
  let usage = null;
  const lines = text.split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) continue;
    const payload = trimmed.slice('data:'.length).trim();
    if (payload === '[DONE]') {
      finished = true;
      continue;
    }
    let event;
    try {
      event = JSON.parse(payload);
    } catch {
      continue;
    }
    if (event.usage !== undefined && event.usage !== null) usage = event.usage;
    const choice = (Array.isArray(event.choices) ? event.choices[0] : undefined) ?? {};
    const delta = choice.delta ?? {};
    if (typeof delta.content === 'string') text_ += delta.content;
    for (const fragment of Array.isArray(delta.tool_calls) ? delta.tool_calls : []) {
      const index = Number(fragment.index ?? 0);
      const current = calls.get(index) ?? { id: null, name: null, arguments: '' };
      if (typeof fragment.id === 'string') current.id = fragment.id;
      if (typeof fragment.function?.name === 'string') current.name = fragment.function.name;
      if (typeof fragment.function?.arguments === 'string') current.arguments += fragment.function.arguments;
      calls.set(index, current);
    }
  }
  const first = calls.get(0) ?? null;
  let args = null;
  let argumentsParseable = false;
  if (first !== null) {
    try {
      args = JSON.parse(first.arguments);
      argumentsParseable = typeof args === 'object' && args !== null && !Array.isArray(args);
    } catch {
      argumentsParseable = false;
    }
  }
  const wellFormed =
    first !== null && first.name === 'read_file' && argumentsParseable && typeof args?.file === 'string' && args.file.trim() !== '';
  const completion = Number(usage?.completion_tokens ?? 0);
  return {
    ok: true,
    model: identity.model,
    stream: true,
    status: 200,
    ms: identity.ms,
    finishReason: finished ? 'done' : 'missing [DONE]',
    usage: { promptTokens: usage?.prompt_tokens ?? null, completionTokens: usage?.completion_tokens ?? null },
    tokensPerSecond: completion > 0 && identity.ms > 0 ? Math.round((completion / (identity.ms / 1000)) * 10) / 10 : null,
    callCount: calls.size,
    toolName: first?.name ?? null,
    argumentsParseable,
    arguments: scrub(JSON.stringify(args)),
    text: scrub(text_),
    rawShape: scrub(JSON.stringify({ finished, events: [...calls.values()] }).slice(0, 900)),
    wellFormed,
  };
}

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const out = path.resolve(root, arg('out', 'nim-probe.json'));
const record = { at: new Date().toISOString(), endpoint: BASE, models: null, probes: [], chosen: null };

const listing = await catalogue();
record.models = listing.ok
  ? { ok: true, count: listing.count, ids: listing.ids, ms: listing.ms }
  : { ok: false, status: listing.status, sentence: listing.sentence, ms: listing.ms };

if (!listing.ok) {
  say(`nim-probe: the catalogue refused: ${listing.sentence}`);
  await writeFile(out, `${JSON.stringify(record, null, 2)}\n`);
  process.exit(1);
}
say(`nim-probe: the catalogue lists ${listing.count} models in ${listing.ms} ms`);

const named = arg('model', PRESET_MODEL);
const present = listing.ids.includes(named);
say(`nim-probe: ${named} is ${present ? 'in the catalogue' : 'NOT in the catalogue'}`);
if (flag('models') || arg('model', null) === null) {
  const interesting = listing.ids.filter((id) => /glm|nemotron|llama|qwen|deepseek|mistral|phi|granite/i.test(id));
  say(`nim-probe: ${interesting.length} of them are a family this build might use:`);
  for (const id of interesting.slice(0, 60)) say(`  ${id}`);
  if (!flag('models')) say(`nim-probe: (--models lists them; the default run goes on to probe a call)`);
}

if (!flag('models')) {
  const first = listing.ids.includes(named)
    ? named
    : listing.ids.find((id) => /glm/i.test(id)) ?? null;
  if (first === null) {
    say('nim-probe: the catalogue serves no model this probe can name, so nothing was called');
  } else {
    say(`nim-probe: probing ${first} with one tool definition`);
    const plain = await probeToolCall(first, { stream: false });
    record.probes.push(plain);
    say(
      plain.ok
        ? `nim-probe: ${first} · ${plain.wellFormed ? 'WELL-FORMED tool call' : 'no usable tool call'} · ${String(plain.usage.completionTokens)} tokens in ${String(plain.ms)} ms · ${String(plain.tokensPerSecond)} tok/s · finish ${String(plain.finishReason)}`
        : `nim-probe: ${first} refused: ${plain.sentence}`,
    );
    if (!plain.wellFormed) say(`nim-probe: its shape was ${plain.rawShape ?? plain.text}`);

    const streamed = await probeToolCall(first, { stream: true });
    record.probes.push(streamed);
    say(
      streamed.ok
        ? `nim-probe: streamed · ${streamed.wellFormed ? 'WELL-FORMED tool call' : 'no usable tool call'} · finish ${String(streamed.finishReason)}`
        : `nim-probe: streaming refused: ${streamed.sentence}`,
    );
    if (streamed.wellFormed && plain.wellFormed) record.chosen = first;
  }
}

await writeFile(out, `${JSON.stringify(record, null, 2)}\n`);
say(`nim-probe: record written to ${out}`);
process.exit(record.chosen === null ? 1 : 0);
