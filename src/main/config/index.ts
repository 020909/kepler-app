/**
 * Composing a config the way the launcher would, and saying where each value came from.
 *
 * The four bands are the whole point: the file, the command line, the environment and
 * the interpolations between keys. A value with no provenance is a value somebody will
 * argue about at four in the afternoon.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import type {
  ComposedConfig,
  ConfigEntry,
  ConfigSource,
  TargetResolution,
} from '../../shared/config.ts';
import { locateSymbol, scanForSymbol, splitTarget } from './python.ts';

type Tree = Record<string, unknown>;
type MutableEntry = { -readonly [Key in keyof ConfigEntry]: ConfigEntry[Key] };

function isTree(value: unknown): value is Tree {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function render(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

/**
 * `--batch_size 32`, `--batch_size=32` and Hydra's `batch_size=32` all mean the same
 * thing to the run, so they mean the same thing here.
 */
export function parseCli(args: readonly string[]): Map<string, string> {
  const overrides = new Map<string, string>();
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!;
    if (!arg.startsWith('--') && !/^[A-Za-z_][\w.]*=/.test(arg)) continue;
    const body = arg.startsWith('--') ? arg.slice(2) : arg;
    const equals = body.indexOf('=');
    if (equals > 0) {
      overrides.set(body.slice(0, equals), body.slice(equals + 1));
      continue;
    }
    const next = args[index + 1];
    if (next !== undefined && !next.startsWith('--')) {
      overrides.set(body, next);
      index += 1;
    } else {
      overrides.set(body, 'true');
    }
  }
  return overrides;
}

function flatten(tree: Tree, prefix = ''): ConfigEntry[] {
  const entries: ConfigEntry[] = [];
  for (const [key, value] of Object.entries(tree)) {
    if (key === 'defaults') continue;
    const at = prefix === '' ? key : `${prefix}.${key}`;
    if (isTree(value)) {
      entries.push(...flatten(value, at));
    } else {
      const rendered = render(value);
      entries.push({
        path: at,
        fileValue: rendered,
        resolvedValue: rendered,
        source: typeof value === 'string' && value.includes('${') ? 'interpolation' : 'file',
        origin: null,
      });
    }
  }
  return entries;
}

export async function readConfigFile(file: string): Promise<Tree> {
  const text = await readFile(file, 'utf8');
  if (file.endsWith('.json')) return JSON.parse(text) as Tree;
  const parsed = parseYaml(text) as unknown;
  return isTree(parsed) ? parsed : {};
}

export interface ComposeOptions {
  readonly file: string;
  /** The text to compose instead of what is on disk: a change is composed before it lands. */
  readonly text?: string;
  readonly cli?: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
  /** Where to look for the code a `_target_` names. Defaults to the config's folder and two above it. */
  readonly roots?: readonly string[];
}

export function parseConfigText(file: string, text: string): Tree {
  if (file.endsWith('.json')) return JSON.parse(text) as Tree;
  const parsed = parseYaml(text) as unknown;
  return isTree(parsed) ? parsed : {};
}

export async function composeConfig(options: ComposeOptions): Promise<ComposedConfig> {
  const tree =
    options.text === undefined ? await readConfigFile(options.file) : parseConfigText(options.file, options.text);
  const improvable: MutableEntry[] = flatten(tree).map((entry) => ({ ...entry }));
  const cli = parseCli(options.cli ?? []);
  const env = options.env ?? {};

  for (const entry of improvable) {
    const leaf = entry.path.split('.').at(-1) ?? entry.path;
    const envKey = `KEPLER_${entry.path.replace(/\./g, '_').toUpperCase()}`;
    const envFallback = `KEPLER_${leaf.toUpperCase()}`;
    const cliHit = cli.get(entry.path) ?? cli.get(leaf);
    if (cliHit !== undefined) {
      entry.source = 'cli';
      entry.resolvedValue = cliHit;
      entry.origin = `--${cli.get(entry.path) !== undefined ? entry.path : leaf}`;
      continue;
    }
    if (env[envKey] !== undefined || env[envFallback] !== undefined) {
      entry.source = 'env';
      entry.resolvedValue = env[envKey] ?? env[envFallback]!;
      entry.origin = env[envKey] !== undefined ? envKey : envFallback;
    }
  }

  const entries: ConfigEntry[] = improvable;
  const unresolved: string[] = [];
  for (const entry of entries) {
    if (entry.source === 'interpolation' && entry.resolvedValue?.includes('${')) {
      unresolved.push(entry.path);
    }
  }

  const targets: TargetResolution[] = [];
  const roots = options.roots ?? [path.dirname(options.file), path.resolve(path.dirname(options.file), '../..')];
  for (const entry of entries) {
    if (!entry.path.endsWith('_target_') || entry.fileValue === null) continue;
    const target = entry.fileValue;
    const { module, symbol } = splitTarget(target);
    const found = (await locateSymbol(roots, module, symbol)) ?? (await scanForSymbol(roots, symbol));
    targets.push({
      target,
      module,
      symbol,
      file: found?.file ?? null,
      line: found?.line ?? null,
      reason: found
        ? null
        : `Kepler could not find ${symbol} under ${roots.join(' or ')}, so this target is a name with no code behind it yet`,
    });
  }

  return { file: options.file, entries, targets, unresolved };
}

export type { ConfigSource };
