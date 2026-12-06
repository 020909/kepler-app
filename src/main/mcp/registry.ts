/**
 * The server registry: what a person added, what they approved, and the connections behind both.
 *
 * The file holds configuration and approvals. The keychain holds the one secret a server can have —
 * an environment map for a stdio server, or a bearer token for an http one — under the service name
 * `kepler-mcp-<id>`. Splitting them this way is what makes the config file safe to read, copy and
 * put in a bug report: it says `hasSecret: true` and never what the secret is.
 *
 * Approvals are per server and per tool and are checked here, not in the panel. A call for a tool
 * nobody approved is refused with a sentence, whichever surface asked for it, and the refusal is a
 * value rather than a throw so the panel can print it and the agent can read it as the tool's answer.
 *
 * Connections are made on demand and kept: a server is a process, and spawning one per call would
 * make the list cost a handshake per row. A connection that died is dropped on the failure that
 * revealed it, so the next call starts a fresh one rather than talking to a corpse.
 */
import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import path from 'node:path';
import {
  mcpAccepted,
  mcpRefused,
  mcpToolId,
  MCP_PRESETS,
  type McpCallView,
  type McpResult,
  type McpServerView,
  type McpServerWrite,
  type McpToolView,
} from '../../shared/mcp.ts';
import { clearSecrets, readSecret, runSecurity, writeSecret, type KeychainRun } from '../keychain/index.ts';
import { McpConnection, type McpServerSpec } from './client.ts';
import { preflightPreset, type McpPreflight } from './preflight.ts';

/** What the registry file holds. Versioned so a later shape can refuse rather than misread. */
interface RegistryFile {
  readonly version: 1;
  readonly servers: readonly StoredServer[];
}

interface StoredServer {
  readonly id: string;
  readonly name: string;
  readonly transport: 'stdio' | 'http';
  readonly command: string;
  readonly args: readonly string[];
  /** The environment variable names, never their values. */
  readonly env: readonly string[];
  readonly url: string;
  readonly enabled: boolean;
  readonly preset: string | null;
  readonly approved: readonly string[];
}

/** The service name a server's secret lives under. Exported so a test can prove where it went. */
export function secretService(id: string): string {
  return `kepler-mcp-${id}`;
}

/** A server id from a name: lowercase, dashes, and a suffix when a name is taken twice. */
export function idFor(name: string, taken: readonly string[]): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const stem = base === '' ? 'server' : base;
  if (!taken.includes(stem)) return stem;
  let index = 2;
  while (taken.includes(`${stem}-${index}`)) index += 1;
  return `${stem}-${index}`;
}

export interface McpRegistryOptions {
  /** The folder the registry file lives in; the profile in production, a temporary folder in a test. */
  readonly profile: string;
  /** The keychain runner, so a test drives the secret path without `security`. */
  readonly keychain?: KeychainRun;
  /** How long a connection may take to open, in milliseconds. */
  readonly timeoutMs?: number;
  /**
   * The folder Kepler itself is installed in, substituted into a preset's `{app}` argument.
   * Defaults to the app folder inside a packaged build and the working directory in development.
   */
  readonly appRoot?: string;
  /** The preset prerequisite check; a test injects one so the refusal path needs no ROS install. */
  readonly preflight?: (kind: McpPreflight) => Promise<string | null>;
}

/** Where this build's own `bin/kepler-mcp.mjs` lives, without asking Electron for it. */
function defaultAppRoot(): string {
  const resources = (process as { readonly resourcesPath?: unknown }).resourcesPath;
  const packaged = (process as { readonly defaultApp?: unknown }).defaultApp !== true;
  return packaged && typeof resources === 'string' && resources !== '' ? path.join(resources, 'app') : process.cwd();
}

export class McpRegistry {
  readonly #file: string;
  readonly #keychain: KeychainRun;
  readonly #timeoutMs: number;
  readonly #appRoot: string;
  readonly #preflight: (kind: McpPreflight) => Promise<string | null>;
  readonly #connections = new Map<string, McpConnection>();
  #servers: StoredServer[];

  constructor(options: McpRegistryOptions) {
    mkdirSync(options.profile, { recursive: true });
    this.#file = path.join(options.profile, 'mcp.json');
    this.#keychain = options.keychain ?? runSecurity;
    this.#timeoutMs = options.timeoutMs ?? 20_000;
    this.#appRoot = options.appRoot ?? defaultAppRoot();
    this.#preflight = options.preflight ?? ((kind) => preflightPreset(kind, this.#appRoot));
    this.#servers = this.#read();
  }

  #read(): StoredServer[] {
    try {
      const text = readFileSync(this.#file, 'utf8');
      const parsed = JSON.parse(text) as Partial<RegistryFile>;
      if (parsed.version !== 1 || !Array.isArray(parsed.servers)) return [];
      return parsed.servers.filter((one): one is StoredServer => typeof one === 'object' && one !== null && typeof (one as StoredServer).id === 'string');
    } catch {
      // A missing file is a first launch; a corrupt one is a file that has to be fixable by hand.
      return [];
    }
  }

  #save(): void {
    const body: RegistryFile = { version: 1, servers: this.#servers };
    const temporary = `${this.#file}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(body, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    renameSync(temporary, this.#file);
  }

  /** The list a settings section renders, with each server's secret presence read from the keychain. */
  async list(): Promise<McpServerView[]> {
    return Promise.all(
      this.#servers.map(async (server) => ({
        id: server.id,
        name: server.name,
        transport: server.transport,
        enabled: server.enabled,
        target: server.transport === 'stdio' ? [server.command, ...server.args].join(' ') : server.url,
        approved: server.approved,
        hasSecret: (await readSecret(secretService(server.id), { run: this.#keychain })) !== null,
        preset: server.preset,
      })),
    );
  }

  /** One server, or a refusal that names it. */
  async view(id: string): Promise<McpResult<McpServerView>> {
    const server = this.#servers.find((one) => one.id === id);
    if (server === undefined) return mcpRefused('unknown-server', `there is no MCP server called \`${id}\`; the list in Integrations names the ones that exist.`);
    const all = await this.list();
    return mcpAccepted(all.find((one) => one.id === id)!);
  }

  /**
   * Add a server, or replace the one whose id was passed.
   *
   * Secrets in the write go straight to the keychain and never to the file; a write with no secrets
   * keeps whatever the keychain already holds, so editing a URL does not silently drop a token.
   */
  async add(write: McpServerWrite): Promise<McpResult<McpServerView>> {
    const name = (write.name ?? '').trim();
    if (name === '') return mcpRefused('bad-request', 'a server needs a name; nothing was added.');
    const transport = write.transport ?? 'stdio';
    const existing = write.id === undefined ? undefined : this.#servers.find((one) => one.id === write.id);
    if (write.id !== undefined && existing === undefined) {
      return mcpRefused('unknown-server', `there is no MCP server called \`${write.id}\` to edit; add it instead.`);
    }
    const id = existing?.id ?? idFor(name, this.#servers.map((one) => one.id));
    if (existing === undefined && this.#servers.some((one) => one.id === id)) {
      return mcpRefused('duplicate-name', `a server called \`${name}\` already exists; give this one a different name.`);
    }
    const command = (write.command ?? existing?.command ?? '').trim();
    const url = (write.url ?? existing?.url ?? '').trim();
    if (transport === 'stdio' && command === '') {
      return mcpRefused('no-command', `${name} needs the command that starts it; nothing was added.`);
    }
    if (transport === 'http' && url === '') {
      return mcpRefused('no-url', `${name} needs the endpoint URL; nothing was added.`);
    }
    /**
     * A preset's prerequisite is checked before the file is written and before any process starts.
     * An edited server is not rechecked: a person who already has it working should not lose the row
     * to a shell that is not sourced today.
     */
    const preset = write.preset ?? existing?.preset ?? null;
    const known = preset === null ? undefined : MCP_PRESETS.find((one) => one.id === preset);
    if (existing === undefined && known?.preflight !== undefined) {
      const refused = await this.#preflight(known.preflight);
      if (refused !== null) return mcpRefused('preflight', refused);
    }
    const env = [...(write.env ?? existing?.env ?? [])].map((one) => one.trim()).filter((one) => one !== '');
    /** `{app}` is this installation, resolved once so the stored target is a command a person can run. */
    const args = [...(write.args ?? existing?.args ?? [])].map((one) => one.split('{app}').join(this.#appRoot));
    const next: StoredServer = {
      id,
      name,
      transport,
      command: transport === 'stdio' ? command : '',
      args,
      env,
      url: transport === 'http' ? url : '',
      enabled: write.enabled ?? existing?.enabled ?? true,
      preset,
      approved: existing?.approved ?? [],
    };
    const secrets = write.secrets ?? {};
    if (Object.keys(secrets).length > 0) {
      await writeSecret(secretService(id), name, JSON.stringify(secrets), this.#keychain);
    }
    this.#servers = existing === undefined ? [...this.#servers, next] : this.#servers.map((one) => (one.id === id ? next : one));
    this.#save();
    await this.#drop(id);
    return this.view(id);
  }

  /** Remove a server, its approval list and its secret. */
  async remove(id: string): Promise<McpResult<{ readonly removed: string }>> {
    const server = this.#servers.find((one) => one.id === id);
    if (server === undefined) return mcpRefused('unknown-server', `there is no MCP server called \`${id}\` to remove.`);
    this.#servers = this.#servers.filter((one) => one.id !== id);
    this.#save();
    await this.#drop(id);
    await clearSecrets(secretService(id), this.#keychain).catch(() => false);
    return mcpAccepted({ removed: id });
  }

  /** Turn a server on or off. Off means no connection is attempted and no tool appears. */
  setEnabled(id: string, enabled: boolean): McpResult<McpServerView> {
    const server = this.#servers.find((one) => one.id === id);
    if (server === undefined) return mcpRefused('unknown-server', `there is no MCP server called \`${id}\`.`);
    this.#servers = this.#servers.map((one) => (one.id === id ? { ...one, enabled } : one));
    this.#save();
    void this.#drop(id);
    const view: McpServerView = {
      id: server.id,
      name: server.name,
      transport: server.transport,
      enabled,
      target: server.transport === 'stdio' ? [server.command, ...server.args].join(' ') : server.url,
      approved: server.approved,
      hasSecret: false,
      preset: server.preset,
    };
    return mcpAccepted(view);
  }

  /**
   * Approve one tool on one server.
   *
   * An approval is not a connection: it is remembered even while the server is off, because a person
   * who approved a tool and unplugged a server has not changed their mind about the tool.
   */
  approve(id: string, tool: string, approved = true): McpResult<readonly string[]> {
    const server = this.#servers.find((one) => one.id === id);
    if (server === undefined) return mcpRefused('unknown-server', `there is no MCP server called \`${id}\` to approve a tool on.`);
    if (tool.trim() === '') return mcpRefused('bad-request', 'no tool was named, so nothing was approved.');
    const next = approved
      ? server.approved.includes(tool)
        ? server.approved
        : [...server.approved, tool]
      : server.approved.filter((one) => one !== tool);
    this.#servers = this.#servers.map((one) => (one.id === id ? { ...one, approved: next } : one));
    this.#save();
    return mcpAccepted(next);
  }

  /** Every enabled server's tools, joined; a server that refuses contributes its sentence, not a throw. */
  async tools(): Promise<{ readonly tools: readonly McpToolView[]; readonly refusals: readonly string[] }> {
    const tools: McpToolView[] = [];
    const refusals: string[] = [];
    for (const server of this.#servers) {
      if (!server.enabled) continue;
      const listed = await this.toolsOf(server.id);
      if (!listed.ok) {
        refusals.push(listed.refusal.sentence);
        continue;
      }
      tools.push(...listed.value);
    }
    return { tools, refusals };
  }

  /** One server's tools, with each one's approval flag read from the stored list. */
  async toolsOf(id: string): Promise<McpResult<McpToolView[]>> {
    const server = this.#servers.find((one) => one.id === id);
    if (server === undefined) return mcpRefused('unknown-server', `there is no MCP server called \`${id}\`.`);
    if (!server.enabled) return mcpRefused('not-enabled', `${server.name} is off, so it offers no tools; turn it on in Integrations to list them.`);
    const connection = await this.#connection(server);
    if (!connection.ok) return connection;
    const listed = await connection.value.listTools();
    if (!listed.ok) {
      await this.#drop(id);
      return listed;
    }
    return mcpAccepted(listed.value.map((one) => ({ ...one, approved: server.approved.includes(one.name) })));
  }

  /**
   * Call one tool.
   *
   * The order is deliberate: the server must exist and be on, the tool must be approved, and only
   * then is a connection made. A refusal therefore costs no process and no network, and a person who
   * has not approved a tool learns that rather than watching a spinner.
   */
  async call(id: string, tool: string, args: Readonly<Record<string, unknown>>): Promise<McpResult<McpCallView>> {
    const server = this.#servers.find((one) => one.id === id);
    if (server === undefined) return mcpRefused('unknown-server', `there is no MCP server called \`${id}\`, so \`${tool}\` cannot be called.`);
    if (!server.enabled) return mcpRefused('not-enabled', `${server.name} is off, so \`${tool}\` cannot be called; turn it on in Integrations.`);
    if (!server.approved.includes(tool)) {
      return mcpRefused('not-approved', `\`${tool}\` on ${server.name} has not been approved; approve it in Integrations, and this call will run.`);
    }
    const connection = await this.#connection(server);
    if (!connection.ok) return connection;
    const called = await connection.value.call(tool, args);
    if (!called.ok) await this.#drop(id);
    return called;
  }

  /** The tools an agent may call, as stable ids, for a catalogue that wants to fold them in. */
  async approvedToolIds(): Promise<readonly string[]> {
    const all = await this.tools();
    return all.tools.filter((one) => one.approved).map((one) => mcpToolId(one.serverId, one.name));
  }

  /**
   * The connection for a server, opened once and kept.
   *
   * A connection that is already open is reused. One that failed is not cached, so the next attempt
   * starts fresh — a server that was starting slowly a minute ago should not be judged by that
   * minute forever.
   */
  async #connection(server: StoredServer): Promise<McpResult<McpConnection>> {
    const existing = this.#connections.get(server.id);
    if (existing !== undefined) return mcpAccepted(existing);
    const secret = await readSecret(secretService(server.id), { run: this.#keychain });
    let parsed: Record<string, string> = {};
    if (secret !== null) {
      try {
        const decoded = JSON.parse(secret) as unknown;
        if (typeof decoded === 'object' && decoded !== null) parsed = Object.fromEntries(Object.entries(decoded).map(([key, value]) => [key, String(value)]));
      } catch {
        parsed = {};
      }
    }
    const spec: McpServerSpec = {
      id: server.id,
      name: server.name,
      transport: server.transport,
      command: server.command,
      args: server.args,
      env: parsed,
      url: server.url,
    };
    const opened = await McpConnection.open(spec, { timeoutMs: this.#timeoutMs });
    if (!opened.ok) return opened;
    this.#connections.set(server.id, opened.value);
    return opened;
  }

  async #drop(id: string): Promise<void> {
    const connection = this.#connections.get(id);
    if (connection === undefined) return;
    this.#connections.delete(id);
    await connection.close();
  }

  /** Close every connection; called when the application quits. */
  async close(): Promise<void> {
    const ids = [...this.#connections.keys()];
    await Promise.all(ids.map((id) => this.#drop(id)));
  }
}

/** The preset list, as the settings row renders it. */
export function presets(): typeof MCP_PRESETS {
  return MCP_PRESETS;
}
