/**
 * Checking a launch file against the workspace it lives in.
 *
 * Three questions, and each one is a failure `roslaunch` reports late and vaguely:
 *
 * 1. **Does `$(find pkg)` name a package this workspace has?** Package discovery reads the workspace's
 *    own `package.xml` files, bounded in depth and count, so the answer is about the checkout in front of
 *    a person rather than about a registry.
 * 2. **Does `$(arg x)` name something anything supplies?** An argument is supplied by the file's own
 *    `<arg>`, by whoever includes it, or by nobody — and "by nobody" is the failure worth naming.
 * 3. **Does every `<include>` exist, and does the argument handoff hold?** A file that does not exist, an
 *    argument passed to a file that does not declare it, and an argument a file needs that nothing passes
 *    are three different sentences, because they are three different fixes.
 *
 * The diagnostics carry a line, so the same surface that underlines a config can underline these.
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { readLaunchFile, type LaunchFile } from '../../shared/launch-file.ts';

export interface LaunchDiagnostic {
  readonly line: number;
  readonly severity: 'error' | 'warning';
  readonly message: string;
}

export interface LaunchReading {
  readonly file: string;
  readonly args: readonly string[];
  readonly includes: readonly string[];
  readonly diagnostics: readonly LaunchDiagnostic[];
}

export interface LaunchReadRequest {
  /** The launch file a person opened. */
  readonly file: string;
  /** The workspace root whose `package.xml` files answer `$(find …)`. Defaults to three folders above. */
  readonly workspace?: string;
  /** The arguments the caller would pass in, which can satisfy an `<arg>` with no default. */
  readonly supplied?: readonly string[];
  /** How far down to look for `package.xml`. Defaults to four. */
  readonly depth?: number;
}

/** Package name → the folder that declares it. Bounded, because a workspace can be enormous. */
export async function discoverPackages(root: string, depth = 4, limit = 400): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  const walk = async (folder: string, left: number): Promise<void> => {
    if (found.size >= limit) return;
    const manifest = path.join(folder, 'package.xml');
    const exists = await stat(manifest).then(() => true).catch(() => false);
    if (exists) {
      const text = await readFile(manifest, 'utf8').catch(() => '');
      const name = /<name>\s*([^<\s]+)\s*<\/name>/.exec(text)?.[1];
      if (name !== undefined && !found.has(name)) found.set(name, folder);
    }
    if (left === 0) return;
    const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      /** Build output and version control are not part of a workspace a person means. */
      if (entry.name === 'node_modules' || entry.name === 'build' || entry.name === 'install' || entry.name === 'log' || entry.name.startsWith('.')) {
        continue;
      }
      await walk(path.join(folder, entry.name), left - 1);
      if (found.size >= limit) return;
    }
  };
  await walk(path.resolve(root), depth);
  return found;
}

const resolve = (text: string, args: Readonly<Record<string, string>>): string =>
  text.replace(/\$\((arg|env)\s+([^)]*)\)/g, (whole, kind: string, name: string) => {
    if (kind === 'arg') return args[name.trim()] ?? whole;
    return process.env[name.trim()] ?? whole;
  });

/** Read one launch file and say what is wrong with it, in the words a person would fix it with. */
export async function readLaunch(request: LaunchReadRequest): Promise<LaunchReading> {
  const file = path.resolve(request.file);
  const text = await readFile(file, 'utf8').catch(() => null);
  if (text === null) {
    throw new Error(`there is no launch file at ${file}, so there is nothing to read`);
  }
  const launch: LaunchFile = readLaunchFile(text, file);
  const workspace = path.resolve(request.workspace ?? path.join(path.dirname(file), '..', '..', '..'));
  const packages = await discoverPackages(workspace, request.depth ?? 4);
  const diagnostics: LaunchDiagnostic[] = [];

  /** The names this file can answer for: its own declarations plus whatever the caller passes in. */
  const declared = new Set(launch.args.map((arg) => arg.name));
  const supplied = new Set(request.supplied ?? []);

  for (const substitution of launch.substitutions) {
    if (substitution.kind === 'find' && !packages.has(substitution.value)) {
      diagnostics.push({
        line: substitution.line,
        severity: 'error',
        message: `$(find ${substitution.value}) names a package that no package.xml under ${workspace} declares, so this substitution cannot resolve`,
      });
    }
    if (substitution.kind === 'arg' && !declared.has(substitution.value) && !supplied.has(substitution.value)) {
      diagnostics.push({
        line: substitution.line,
        severity: 'error',
        message: `$(arg ${substitution.value}) is used and this file declares no <arg name="${substitution.value}"> and nothing passes it, which is the argument roslaunch fails on a file you did not open`,
      });
    }
  }

  for (const include of launch.includes) {
    const target = path.resolve(path.dirname(file), resolve(include.file, include.args));
    const exists = await stat(target).then((stats) => stats.isFile()).catch(() => false);
    if (!exists) {
      diagnostics.push({
        line: include.line,
        severity: 'error',
        message: `<include file="${include.file}"> names ${target}, which is not a file`,
      });
      continue;
    }
    const included = readLaunchFile(await readFile(target, 'utf8').catch(() => ''), target);
    const declaredThere = new Set(included.args.map((arg) => arg.name));
    for (const name of Object.keys(include.args)) {
      if (!declaredThere.has(name)) {
        diagnostics.push({
          line: include.line,
          severity: 'warning',
          message: `this include passes ${name}, and ${path.basename(target)} declares no such argument, so it is dropped silently`,
        });
      }
    }
    for (const arg of included.args) {
      if (arg.defaultValue === null && include.args[arg.name] === undefined) {
        diagnostics.push({
          line: include.line,
          severity: 'error',
          message: `${path.basename(target)} requires ${arg.name} and this include passes nothing for it, so the included file cannot start`,
        });
      }
    }
  }

  return {
    file,
    args: launch.args.map((arg) => arg.name),
    includes: launch.includes.map((include) => include.file),
    diagnostics,
  };
}
