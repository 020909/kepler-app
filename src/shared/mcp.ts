/**
 * MCP, as Kepler configures it and shows it.
 *
 * An MCP server is a program that offers tools over one of two transports: a child process speaking
 * JSON lines on its stdio, or an HTTP endpoint speaking Streamable HTTP. Kepler stores the servers a
 * person added, the tools they approved, and nothing else here — the client and the registry live in
 * the main process, because a server is a process and a secret.
 *
 * Two rules are visible in these types. A secret never sits in the config file: `McpServerView` says
 * only whether one is held, and the value lives in the keychain under the server's own service name.
 * And an approval is per server and per tool, never per server wholesale, because a server that
 * later grows a `delete_everything` should not inherit the trust given to `search_models`.
 *
 * The sentences are placeholder copy. `CAPY-UI-REQUESTS.md` records each one with the fact it
 * states and asks the designer for the final wording; the tests hold the fact, never the phrasing.
 */

export type McpTransportKind = 'stdio' | 'http';

/** What a server looks like to the settings list. Never carries a secret. */
export interface McpServerView {
  readonly id: string;
  readonly name: string;
  readonly transport: McpTransportKind;
  readonly enabled: boolean;
  /** The command for a stdio server, or the URL for an http one. Never a secret. */
  readonly target: string;
  /** The tool names a person approved, in the order they were approved. */
  readonly approved: readonly string[];
  /** Whether the keychain holds an environment or bearer secret for this server. */
  readonly hasSecret: boolean;
  /** The preset this server was added from, or null when it was typed in. */
  readonly preset: string | null;
}

/** What a person writes when they add or edit a server. */
export interface McpServerWrite {
  readonly id?: string;
  readonly name?: string;
  readonly transport?: McpTransportKind;
  readonly command?: string;
  readonly args?: readonly string[];
  /** Environment variable names for a stdio server. The values go to the keychain, never the file. */
  readonly env?: readonly string[];
  readonly url?: string;
  /** Environment values and bearer tokens for this write only; they are stored as one keychain item. */
  readonly secrets?: Readonly<Record<string, string>>;
  readonly enabled?: boolean;
  readonly preset?: string | null;
}

/** One tool a server offers, as the list shows it. */
export interface McpToolView {
  readonly serverId: string;
  readonly serverName: string;
  /** The name the server gave it. */
  readonly name: string;
  /** The stable id the agent sees: `mcp.<serverId>.<name>`. */
  readonly id: string;
  readonly title: string | null;
  readonly description: string | null;
  /** The tool's input schema, as the server reported it. Opaque to everything above the panel. */
  readonly inputSchema: unknown;
  readonly approved: boolean;
}

/** What a call returned, flattened to what a transcript can hold. */
export interface McpCallView {
  readonly serverId: string;
  readonly tool: string;
  readonly ok: boolean;
  /** The text blocks the server returned, joined by newlines; a non-text block is named, not decoded. */
  readonly text: string;
  readonly isError: boolean;
}

/** Why a server call did not happen. One code, one sentence, and never a stack. */
export type McpRefusalCode =
  | 'unknown-server'
  | 'not-enabled'
  | 'no-command'
  | 'no-url'
  | 'spawn-failed'
  | 'handshake'
  | 'version'
  | 'died'
  | 'timeout'
  | 'not-approved'
  | 'no-tools'
  | 'tool-failed'
  | 'bad-request'
  | 'duplicate-name'
  /** The preset's own prerequisite is not on this machine, so nothing was started. */
  | 'preflight';

export interface McpRefusal {
  readonly code: McpRefusalCode;
  readonly sentence: string;
}

export type McpResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly refusal: McpRefusal };

export function mcpRefused(code: McpRefusalCode, sentence: string): { readonly ok: false; readonly refusal: McpRefusal } {
  return { ok: false, refusal: { code, sentence } };
}

export function mcpAccepted<T>(value: T): { readonly ok: true; readonly value: T } {
  return { ok: true, value };
}

export interface McpPreset {
  readonly id: string;
  readonly name: string;
  readonly transport: McpTransportKind;
  /** The endpoint for an http server, or the command line shown for a stdio one. */
  readonly url: string;
  /** One line a person reads before adding it. */
  readonly description: string;
  /** For a stdio server: the command and its arguments. `{root}` is the open project, `{app}` Kepler itself. */
  readonly command?: string;
  readonly args?: readonly string[];
  /** A prerequisite the registry checks before it writes the server; a failed check adds nothing. */
  readonly preflight?: 'ros2' | 'kepler';
  /** The hosted server needs a bearer token the person pastes; it goes to the keychain, never to the file. */
  readonly needsKey?: boolean;
}

/**
 * The presets, each one open to a documented server and nothing invented.
 *
 * The endpoint is the Hub's own Streamable HTTP server, which is what `https://huggingface.co/mcp`
 * answers to today: a POST carries JSON-RPC, and a GET is refused with the instruction to use POST.
 * Its tools need a Hugging Face token, so the server is added disabled-with-no-secret until one is
 * pasted into the server's row; without it every call is a sentence, not a spinner.
 *
 * The other rows were checked against their own documentation rather than a directory listing:
 * W&B publishes a hosted endpoint at `mcp.withwandb.com/mcp`; MLflow serves `mlflow mcp run` from
 * `mlflow[mcp]` 3.5.1 or newer; ROS 2's `ros-mcp` is published on PyPI and started with `uvx`; and
 * Kepler's own server is the script this repository ships, not a package from somewhere else.
 */
export const MCP_PRESETS: readonly McpPreset[] = [
  {
    id: 'hugging-face',
    name: 'Hugging Face',
    transport: 'http',
    url: 'https://huggingface.co/mcp',
    description: 'Search models, datasets and papers on the Hub. Needs a Hugging Face token.',
  },
  {
    id: 'github',
    name: 'GitHub',
    transport: 'http',
    url: 'https://api.githubcopilot.com/mcp/',
    description: 'Read issues, pull requests and code in your repositories. Needs a GitHub token.',
  },
  {
    id: 'filesystem',
    name: 'Filesystem',
    transport: 'stdio',
    url: 'npx -y @modelcontextprotocol/server-filesystem <project>',
    description: 'Lets the agent read and write files inside the open project, and nowhere else.',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-filesystem', '{root}'],
  },
  {
    id: 'ros2',
    name: 'ROS 2',
    transport: 'stdio',
    url: 'uvx ros-mcp --transport=stdio',
    description: 'List, read and call ROS 2 topics, services and actions through rosbridge. Needs ROS 2 sourced on this machine and uv.',
    command: 'uvx',
    args: ['ros-mcp', '--transport=stdio'],
    preflight: 'ros2',
  },
  {
    id: 'wandb',
    name: 'Weights & Biases',
    transport: 'http',
    url: 'https://mcp.withwandb.com/mcp',
    description: 'Query W&B runs, sweeps, traces and reports. Paste a W&B API key when adding it; the key goes to the keychain, not the server file.',
    needsKey: true,
  },
  {
    id: 'mlflow',
    name: 'MLflow',
    transport: 'stdio',
    url: 'mlflow mcp run',
    description: 'Search traces, read a trace and log feedback in a local MLflow. Needs MLflow 3.5.1 or newer with the mcp extra.',
    command: 'mlflow',
    args: ['mcp', 'run'],
  },
  {
    id: 'kepler',
    name: 'Kepler (this machine)',
    transport: 'stdio',
    url: 'node --experimental-strip-types <Kepler>/bin/kepler-mcp.mjs',
    description: 'Kepler’s own data, audit and score tools, served over stdio by bin/kepler-mcp.mjs. Needs Node 22 or newer and the source tree that script imports; a packaged build says so instead of adding a server that cannot start.',
    command: 'node',
    args: ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', '{app}/bin/kepler-mcp.mjs'],
    preflight: 'kepler',
  },
];

/** The stable id a tool is called by, in a transcript and in the agent's catalogue. */
export function mcpToolId(serverId: string, tool: string): string {
  return `mcp.${serverId}.${tool}`;
}

/** The one line the settings list prints for a server, or for one that has never answered. */
export function serverSentence(server: McpServerView, toolCount: number | null): string {
  if (!server.enabled) return `${server.name} · off`;
  if (toolCount === null) return `${server.name} · ${server.transport} · not connected`;
  return `${server.name} · ${server.transport} · ${toolCount} ${toolCount === 1 ? 'tool' : 'tools'} · ${server.approved.length} approved`;
}

/** What the empty list says: one sentence, and nothing else. */
export const NO_SERVERS = 'no MCP servers yet; a server gives the agent tools that live outside this application.';

/** The tool-count shape a server's row prints, so two servers cannot disagree about the grammar. */
export function toolCountSentence(count: number): string {
  return count === 0 ? 'no tools' : `${count} ${count === 1 ? 'tool' : 'tools'}`;
}
