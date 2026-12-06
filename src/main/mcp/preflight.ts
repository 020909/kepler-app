/**
 * What a preset needs before it may be written, checked without starting the server.
 *
 * The ROS 2 preset is the one that needs this. `uvx ros-mcp` starts a bridge client, and a machine
 * with neither `uv` nor a sourced ROS 2 gets a process that dies during the handshake with a sentence
 * about JSON-RPC — which tells a person nothing about the two things they have to install. So the
 * check runs the two commands themselves, for their presence, and returns the sentence to print.
 *
 * Nothing here starts an MCP server and nothing reads a secret: `--version`/`--help` only. The check
 * is injectable on the registry so the refusal path is a test, not a machine's accident.
 */
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { McpPreset } from '../../shared/mcp.ts';

/** The prerequisite names live on the preset shape, so a preset cannot declare one this module cannot check. */
export type McpPreflight = NonNullable<McpPreset['preflight']>;

/** Whether a command answers at all; a non-zero exit still means it exists. */
function answers(command: string, args: readonly string[], ms = 5_000): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(command, [...args], { timeout: ms, windowsHide: true }, (error) => {
      if (error === null) return resolve(true);
      const code = (error as { code?: unknown }).code;
      /** ENOENT means "not installed"; a binary that hung is not a working install either. */
      resolve(code !== 'ENOENT' && (error as { killed?: unknown }).killed !== true);
    });
  });
}

/**
 * The refusal a preset's prerequisites owe a person, or null when everything answers.
 *
 * The order is the order a person installs them in: `uv` first because the command line is `uvx`,
 * then ROS 2 because the server reads its environment. Each sentence names the one thing missing and
 * says that nothing was added, so a failed check is not mistaken for a server that was added and
 * turned off.
 */
export async function preflightPreset(kind: McpPreflight, appRoot = process.cwd()): Promise<string | null> {
  if (kind === 'ros2') {
    if (!(await answers('uvx', ['--version']))) {
      return 'ROS 2 needs `uv` on this machine to start its server, and `uvx` did not answer; nothing was added. Install uv (https://astral.sh/uv), then add this preset again.';
    }
    if (!(await answers('ros2', ['--help']))) {
      return 'ROS 2 is not on this machine: `ros2` did not answer, so nothing was added. Install ROS 2, source /opt/ros/<distro>/setup.bash in the shell that launches Kepler, then add this preset again.';
    }
    return null;
  }
  if (kind === 'kepler') {
    /**
     * `bin/kepler-mcp.mjs` imports TypeScript under `src/`, and a packaged application copies `bin/`
     * but not the source tree. Adding the preset there would write a row whose process dies on its
     * first import, so the check refuses before the file is written and says why.
     */
    if (!existsSync(path.join(appRoot, 'src', 'main', 'mcp-server', 'server.ts'))) {
      return 'Kepler’s own MCP server needs the source checkout: `bin/kepler-mcp.mjs` imports TypeScript from `src/`, and this build ships only the compiled app. Run Kepler from a clone to add this preset; nothing was added.';
    }
    return null;
  }
  /** Closed by type today; a persisted kind from a newer build still refuses rather than starts unchecked. */
  const unknown: never = kind;
  return `this build does not know how to check \`${String(unknown)}\`, so nothing was added.`;
}
