/**
 * One connection to one MCP server, and every way it can fail said in a sentence.
 *
 * The SDK does the protocol; this module owns the three things the protocol does not: a deadline on
 * every step, a classification of each failure into the sentence a person reads, and a close that
 * actually kills the child. A server is somebody else's program, so the failure modes are the point:
 * it may not exist, it may speak something that is not MCP, it may be a version this build does not
 * speak, it may die mid-call, or it may simply never answer. Each of those is a different sentence,
 * because "connection failed" tells a person nothing they can act on.
 *
 * The client never logs a tool's arguments or result: a call can carry a dataset name or a token,
 * and the transcript records what the tool returned only through the caller that chose to.
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import {
  mcpAccepted,
  mcpRefused,
  type McpCallView,
  type McpRefusal,
  type McpResult,
  type McpToolView,
  type McpTransportKind,
} from '../../shared/mcp.ts';

/** What a connection needs to know about the server it is opening. */
export interface McpServerSpec {
  readonly id: string;
  readonly name: string;
  readonly transport: McpTransportKind;
  readonly command?: string;
  readonly args?: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
  readonly url?: string;
}

export interface McpOpenOptions {
  /** How long the handshake may take. A local server answers in milliseconds; a hosted one may be slow. */
  readonly timeoutMs?: number;
  /** The version this build reports to a server, and the one a mismatch sentence names. */
  readonly clientName?: string;
  readonly clientVersion?: string;
}

/** The one header a hosted server needs from the keychain; exported so a test can prove the mapping. */
export function httpAuthorization(spec: McpServerSpec): Record<string, string> {
  const authorization = spec.env?.['Authorization']?.trim();
  return authorization === undefined || authorization === '' ? {} : { Authorization: authorization };
}

const DEFAULT_TIMEOUT_MS = 20_000;
const CLIENT_NAME = 'kepler';
const CLIENT_VERSION = '0.9.0';

/**
 * Race work against a deadline without leaving a rejection behind.
 *
 * The naive `Promise.race([work, rejectAfter])` leaves `work` running with no handler, and a server
 * that rejects a minute later takes the whole process down with an unhandled rejection. So both arms
 * are settled values here: the work's result or error, and a `timedOut` flag. A timeout that wins
 * means the work is abandoned, and its eventual answer is swallowed on purpose.
 */
async function guard<T>(work: Promise<T>, ms: number): Promise<{ readonly ok: true; readonly value: T } | { readonly ok: false; readonly timedOut: boolean; readonly error: unknown }> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const settled = work.then(
    (value) => ({ ok: true as const, value }),
    (error: unknown) => ({ ok: false as const, timedOut: false, error }),
  );
  const timeout = new Promise<{ readonly ok: false; readonly timedOut: true; readonly error: null }>((resolve) => {
    timer = setTimeout(() => resolve({ ok: false, timedOut: true, error: null }), ms);
  });
  try {
    return await Promise.race([settled, timeout]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

const timeoutRefusal = (name: string, ms: number): McpRefusal => ({
  code: 'timeout',
  sentence: `${name} did not answer within ${Math.round(ms / 1000)} seconds; the call was abandoned rather than left waiting, and the server may still be starting.`,
});

/**
 * Turn whatever the SDK threw into the one sentence it deserves.
 *
 * The order matters: a missing binary and a refused port are both "spawn failed" and both name
 * exactly what to fix, while a protocol error is a different fact from a handshake that never
 * completed. `phase` says which step was running, because the same message means different things
 * while connecting and during a call.
 */
export function refusalOf(error: unknown, phase: 'connect' | 'list' | 'call', name: string): McpRefusal {
  const message = error instanceof Error ? error.message : String(error);
  const code = (error as { code?: unknown }).code;
  if (/protocol version|unsupported protocol/i.test(message)) {
    return {
      code: 'version',
      sentence: `${name} speaks a version of MCP this build does not: ${message.split('\n')[0]}. Nothing was called, because half-understanding a protocol is worse than refusing it.`,
    };
  }
  if (code === 'ENOENT' || /ENOENT|spawn .* ENOENT/i.test(message)) {
    return {
      code: 'spawn-failed',
      sentence: `${name} could not be started: the command it names is not on this machine, or is not executable. Check the command in its row.`,
    };
  }
  if (/ECONNREFUSED|ENOTFOUND|EAI_AGAIN|fetch failed|network/i.test(message)) {
    return {
      code: 'spawn-failed',
      sentence: `${name} could not be reached: ${message.split('\n')[0]}. The endpoint may be down, or this machine may be offline.`,
    };
  }
  if (/timed? ?out|ETIMEDOUT/i.test(message)) {
    return { code: 'timeout', sentence: `${name} stopped answering, and the call was abandoned rather than left waiting.` };
  }
  if (phase === 'call') {
    return {
      code: 'died',
      sentence: `${name} stopped while the call was running; its process is gone, so the call did not finish. Its row in Integrations can start it again.`,
    };
  }
  if (phase === 'list') {
    return { code: 'tool-failed', sentence: `${name} answered, but its tool list could not be read: ${message.split('\n')[0]}.` };
  }
  return {
    code: 'handshake',
    sentence: `${name} answered, but not with an MCP handshake: ${message.split('\n')[0]}. It may be a different program on that command or port.`,
  };
}

/** What the SDK's content blocks flatten to: text joined, and every other kind named. */
export function textOf(content: readonly { readonly type?: string; readonly text?: string }[] | undefined): string {
  if (content === undefined) return '';
  return content
    .map((block) => (block.type === 'text' ? (block.text ?? '') : `<${block.type ?? 'unknown'} block>`))
    .join('\n')
    .trim();
}

export class McpConnection {
  readonly spec: McpServerSpec;
  readonly #client: Client;
  #closed = false;

  private constructor(spec: McpServerSpec, client: Client) {
    this.spec = spec;
    this.#client = client;
  }

  /**
   * Open one connection.
   *
   * A stdio server is spawned with the environment it was configured with plus the values from the
   * keychain; an http server is reached at its URL. The child's stderr is piped to `ignore` rather
   * than inherited: a server that prints its own banner into Kepler's terminal is noise nobody asked
   * for, and the failure sentences already carry what matters.
   */
  static async open(spec: McpServerSpec, options: McpOpenOptions = {}): Promise<McpResult<McpConnection>> {
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    let transport: Transport;
    if (spec.transport === 'stdio') {
      if ((spec.command ?? '').trim() === '') {
        return mcpRefused('no-command', `${spec.name} has no command to run; add one in its row, for example npx with the server's package as its argument.`);
      }
      transport = new StdioClientTransport({
        command: spec.command!,
        args: [...(spec.args ?? [])],
        env: { ...(process.env as Record<string, string>), ...(spec.env ?? {}) },
        stderr: 'ignore',
      });
    } else {
      if ((spec.url ?? '').trim() === '') {
        return mcpRefused('no-url', `${spec.name} has no URL; add the endpoint its author published, for example https://huggingface.co/mcp.`);
      }
      /** A parsed keychain value is in `spec.env`; a hosted server that needs a bearer token gets it here. */
      const headers = httpAuthorization(spec);
      transport = new StreamableHTTPClientTransport(
        new URL(spec.url!),
        Object.keys(headers).length === 0 ? {} : { requestInit: { headers } },
      );
    }

    const client = new Client({ name: options.clientName ?? CLIENT_NAME, version: options.clientVersion ?? CLIENT_VERSION }, { capabilities: {} });
    const connected = await guard(client.connect(transport), timeoutMs);
    if (!connected.ok) {
      await transport.close().catch(() => undefined);
      if (connected.timedOut) return mcpRefused('timeout', timeoutRefusal(spec.name, timeoutMs).sentence);
      const refusal = refusalOf(connected.error, 'connect', spec.name);
      return mcpRefused(refusal.code, refusal.sentence);
    }
    return mcpAccepted(new McpConnection(spec, client));
  }

  /** The tools the server offers, with the approved flag left to the registry that knows it. */
  async listTools(): Promise<McpResult<Omit<McpToolView, 'approved'>[]>> {
    const asked = await guard(this.#client.listTools(), DEFAULT_TIMEOUT_MS);
    if (!asked.ok) {
      const refusal = asked.timedOut
        ? { code: 'timeout' as const, sentence: `${this.spec.name} did not answer the tool list within ${Math.round(DEFAULT_TIMEOUT_MS / 1000)} seconds.` }
        : refusalOf(asked.error, 'list', this.spec.name);
      return mcpRefused(refusal.code, refusal.sentence);
    }
    const tools = (asked.value.tools ?? []).map((one) => ({
      serverId: this.spec.id,
      serverName: this.spec.name,
      name: one.name,
      id: `mcp.${this.spec.id}.${one.name}`,
      title: typeof one.title === 'string' ? one.title : null,
      description: typeof one.description === 'string' ? one.description : null,
      inputSchema: one.inputSchema ?? {},
    }));
    return mcpAccepted(tools);
  }

  /** Call one tool and flatten what it returned. */
  async call(name: string, args: Readonly<Record<string, unknown>>): Promise<McpResult<McpCallView>> {
    const asked = await guard(this.#client.callTool({ name, arguments: { ...args } }), DEFAULT_TIMEOUT_MS);
    if (!asked.ok) {
      const refusal = asked.timedOut
        ? { code: 'timeout' as const, sentence: `${this.spec.name} did not answer the call within ${Math.round(DEFAULT_TIMEOUT_MS / 1000)} seconds; it was abandoned rather than left waiting.` }
        : refusalOf(asked.error, 'call', this.spec.name);
      return mcpRefused(refusal.code, refusal.sentence);
    }
    const answer = asked.value;
    const content = Array.isArray(answer.content) ? (answer.content as { type?: string; text?: string }[]) : [];
    return mcpAccepted({
      serverId: this.spec.id,
      tool: name,
      ok: answer.isError !== true,
      text: textOf(content),
      isError: answer.isError === true,
    });
  }

  /** Close the connection and, for a stdio server, the child process with it. */
  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    await this.#client.close().catch(() => undefined);
  }
}
