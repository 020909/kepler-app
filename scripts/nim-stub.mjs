#!/usr/bin/env node
/**
 * A stub that speaks NIM's shape, for proving the harness before a real key is in reach.
 *
 *   node scripts/nim-stub.mjs --port 0
 *
 * This is **not** a model and it is not evidence about one. It exists so `nim-prove.mjs` can be run
 * end to end — streaming tool-call fragments, a proposal, an unsupported number — against a server
 * that answers in the provider's own shape, on a machine with no key. The proving run that goes into
 * `reports/KEPL-127.md` is the one against NVIDIA, and a stub must never be mistaken for it.
 *
 * It answers three ways, chosen by what the last user message asks:
 *
 *   - a read: `read_file` on `sim/rig.py` first, then a prose answer claiming the seed expression;
 *   - a change: `propose_edit` with a whole-file replacement of `sim/rollout.py`;
 *   - a rate: a prose answer with a percentage, which no tool returned, so provenance has something
 *     real to catch.
 */
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const arg = (name, fallback) => {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 || process.argv[index + 1] === undefined ? fallback : process.argv[index + 1];
};
const port = Number(arg('port', 0));
let mints = 0;

function toolCall(id, name, args) {
  return [
    `data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id, type: 'function', function: { name, arguments: '' } }] } }] })}\n\n`,
    `data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: JSON.stringify(args) } }] } }] })}\n\n`,
    `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] })}\n\n`,
    `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 900, completion_tokens: 40 } })}\n\n`,
    'data: [DONE]\n\n',
  ];
}

function prose(text) {
  return [
    `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: text } }] })}\n\n`,
    `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`,
    `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 1200, completion_tokens: 60 } })}\n\n`,
    'data: [DONE]\n\n',
  ];
}

function reply(body) {
  mints += 1;
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const lastUser = [...messages].reverse().find((message) => message.role === 'user')?.content ?? '';
  const sawToolResult = messages.some((message) => message.role === 'tool');
  const firstUser = messages.find((message) => message.role === 'user')?.content ?? '';

  if (/seed argument/i.test(firstUser) && !sawToolResult) {
    const source = readFileSync(path.join(root, 'sim/rollout.py'), 'utf8');
    return toolCall(`call_${String(mints)}`, 'propose_edit', {
      file: 'sim/rollout.py',
      content: source.replace('default=1000', 'default=1001'),
    });
  }
  if (/seed argument/i.test(firstUser)) {
    return prose('The proposal is in the pane; nothing was written until it is accepted.');
  }
  if (/percentage/i.test(firstUser) && !sawToolResult) {
    return prose('About 65.4% of the episodes are successful, judged from the folder.');
  }
  if (/sim\/rig\.py/i.test(firstUser) && !sawToolResult) {
    return toolCall(`call_${String(mints)}`, 'read_file', { file: 'sim/rig.py', offset: 220, limit: 60 });
  }
  if (/sim\/rig\.py/i.test(lastUser) || sawToolResult) {
    return prose('The episode reset uses `self.episode + 1000`, on line 230 of sim/rig.py.');
  }
  return prose('I did not find what that asked for in this folder.');
}

const server = createServer((request, response) => {
  if (request.method === 'GET' && (request.url ?? '').startsWith('/v1/models')) {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ data: [{ id: 'z-ai/glm-5.3-flash', object: 'model', owned_by: 'stub' }] }));
    return;
  }
  if (request.method === 'POST' && (request.url ?? '').startsWith('/v1/chat/completions')) {
    let raw = '';
    request.on('data', (chunk) => (raw += chunk));
    request.on('end', () => {
      let body = {};
      try {
        body = JSON.parse(raw);
      } catch {
        response.writeHead(400, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ error: { message: 'not JSON' } }));
        return;
      }
      const events = reply(body);
      if (body.stream === true) {
        response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
        for (const event of events) response.write(event);
        response.end();
        return;
      }
      /** The same answer, unstreamed: the message shape rather than the events. */
      const call = events[0].slice(6).trim();
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ choices: [{ index: 0, message: JSON.parse(call).choices[0].delta, finish_reason: 'tool_calls' }] }));
    });
    return;
  }
  response.writeHead(404, { 'content-type': 'application/json' });
  response.end(JSON.stringify({ error: { message: 'no such path' } }));
});

server.listen(port, '127.0.0.1', () => {
  const address = server.address();
  console.log(`nim-stub: listening on http://127.0.0.1:${String(address.port)}`);
});
