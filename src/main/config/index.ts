/**
 * Composing a config the way the launcher would, and saying where each value came from.
 *
 * The four bands are the whole point: the file, the command line, the environment and the
 * interpolations between keys. A Hydra `defaults` chain is the fifth question a workbench
 * has to answer, because the file on screen is often not the file the value was written in.
 * Every leaf therefore carries the file and the line it came from, even when that file is
 * somewhere else in the tree.
 *
 * The resolver does not pretend to be Hydra. It follows named defaults entries, merges in
 * the order `_self_` names, and resolves key interpolations. It does not run `${eval:…}` or
 * any other custom resolver, and it says so on the row instead of printing a guess.
 */
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { isAlias, isMap, isScalar, parseDocument, type Document } from 'yaml';
import type {
  ComposedConfig,
  ConfigEntry,
  ConfigSource,
  DefaultsEntry,
  TargetResolution,
} from '../../shared/config.ts';
import { locateSymbol, scanForSymbol, splitTarget } from './python.ts';

type Tree = Record<string, unknown>;
type MutableEntry = { -readonly [Key in keyof ConfigEntry]: ConfigEntry[Key] };

/** Which file wrote one leaf, and on which line, after the defaults chain merged. */
interface Origin {
  readonly file: string;
  readonly line: number | null;
  /** The defaults entry that reached the file, or null when it is the file on screen. */
  readonly via: string | null;
}

interface Loaded {
  readonly file: string;
  readonly tree: Tree;
  /** Leaf paths in this file, and the line the key sits on. */
  readonly lines: ReadonlyMap<string, number>;
  /** True when the file declares `# @package _global_`, so its keys land at the root. */
  readonly globalPackage: boolean;
}

interface Composition {
  readonly tree: Tree;
  readonly origins: ReadonlyMap<string, Origin>;
  readonly files: readonly string[];
  readonly defaults: readonly DefaultsEntry[];
  /** True when the file itself declares `# @package _global_`. */
  readonly globalPackage: boolean;
}

const CONFIG_EXTENSIONS = ['.yaml', '.yml', '.json'];
const MAX_DEFAULTS_DEPTH = 6;

function isTree(value: unknown): value is Tree {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function render(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function lineStarts(text: string): number[] {
  const starts = [0];
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '\n') starts.push(index + 1);
  }
  return starts;
}

function lineAt(starts: readonly number[], offset: number): number {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (starts[middle]! <= offset) low = middle;
    else high = middle - 1;
  }
  return low + 1;
}

/**
 * Every leaf path in a document, with the line its key sits on.
 *
 * The path scheme is exactly `flatten`'s: a nested map contributes `parent.child`, and an
 * array is a leaf rendered as JSON. That is what makes a bindings row's line the line a
 * click can open, including a row that lives in another file.
 */
function pathLines(document: Document, text: string): Map<string, number> {
  const starts = lineStarts(text);
  const found = new Map<string, number>();
  const visit = (node: unknown, prefix: string): void => {
    if (!isMap(node)) return;
    for (const pair of node.items) {
      const keyNode = pair.key;
      if (!isScalar(keyNode)) continue;
      const key = String(keyNode.value);
      if (prefix === '' && key === 'defaults') continue;
      const at = prefix === '' ? key : `${prefix}.${key}`;
      const range = keyNode.range;
      if (range !== undefined && range !== null) found.set(at, lineAt(starts, range[0]));
      if (isMap(pair.value)) {
        visit(pair.value, at);
        continue;
      }
      /**
       * An alias carries the lines of the anchor it names, not the line the alias is on:
       * `shape_meta: *shape_meta` is a value written once, and the panel should open the
       * place it was written.
       */
      if (isAlias(pair.value)) {
        const anchored = pair.value.resolve(document);
        if (isMap(anchored)) visit(anchored, at);
      }
    }
  };
  visit(document.contents, '');
  return found;
}

function parseInto(file: string, text: string): Loaded {
  const document = parseDocument(text);
  // A document with errors is a file that will not load. The old parser threw here, and
  // the change panel's "would fail at load" verdict is built on that throw.
  if (document.errors.length > 0) {
    throw new Error(document.errors[0]?.message ?? `${file} does not parse`);
  }
  const tree = (document.toJS() ?? {}) as unknown;
  return {
    file,
    tree: isTree(tree) ? tree : {},
    lines: pathLines(document, text),
    globalPackage: /^#\s*@package\s+_global_/m.test(text),
  };
}

export async function readConfigFile(file: string): Promise<Tree> {
  const text = await readFile(file, 'utf8');
  return parseConfigText(file, text);
}

export function parseConfigText(file: string, text: string): Tree {
  const document = parseDocument(text);
  if (document.errors.length > 0) {
    throw new Error(document.errors[0]?.message ?? `${file} does not parse`);
  }
  const parsed = document.toJS() as unknown;
  return isTree(parsed) ? parsed : {};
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

/** One defaults entry, as the file writes it and as it resolves to a file. */
interface DefaultsPlan {
  readonly key: string;
  readonly group: string | null;
  readonly name: string | null;
  readonly optional: boolean;
  readonly self: boolean;
}

export function parseDefaults(entries: readonly unknown[]): DefaultsPlan[] {
  const plans: DefaultsPlan[] = [];
  for (const entry of entries) {
    if (entry === '_self_') {
      plans.push({ key: '_self_', group: null, name: null, optional: false, self: true });
      continue;
    }
    if (typeof entry === 'string') {
      plans.push({ key: entry, group: null, name: entry, optional: false, self: false });
      continue;
    }
    if (!isTree(entry)) continue;
    const optional = entry['optional'] === true;
    for (const [group, value] of Object.entries(entry)) {
      if (group === 'override' || group === 'optional') continue;
      if (typeof value === 'string') {
        plans.push({ key: `${group}: ${value}`, group, name: value, optional, self: false });
      } else {
        plans.push({ key: group, group, name: null, optional, self: false });
      }
    }
  }
  return plans;
}

function mergeTrees(base: Tree, over: Tree): Tree {
  const merged: Tree = { ...base };
  for (const [key, value] of Object.entries(over)) {
    if (key === 'defaults') continue;
    const previous = merged[key];
    merged[key] = isTree(value) && isTree(previous) ? mergeTrees(previous, value) : value;
  }
  return merged;
}

function mergeOrigins(
  base: ReadonlyMap<string, Origin>,
  over: ReadonlyMap<string, Origin>,
): Map<string, Origin> {
  const merged = new Map(base);
  for (const [key, origin] of over) merged.set(key, origin);
  return merged;
}

async function candidateFiles(file: string, plan: DefaultsPlan): Promise<string[]> {
  const directory = path.dirname(file);
  const names: string[] = [];
  if (plan.name === null) return names;
  const direct = plan.name.endsWith('.yaml') || plan.name.endsWith('.yml') || plan.name.endsWith('.json')
    ? [plan.name]
    : CONFIG_EXTENSIONS.map((extension) => `${plan.name}${extension}`);
  const bases = plan.group === null ? [directory] : [path.join(directory, plan.group), directory];
  for (const base of bases) {
    for (const name of direct) names.push(path.join(base, name));
  }
  return names;
}

async function loadFirst(file: string, plan: DefaultsPlan): Promise<string | null> {
  for (const candidate of await candidateFiles(file, plan)) {
    try {
      await access(candidate);
      return candidate;
    } catch {
      continue;
    }
  }
  return null;
}

/**
 * The composition of one file and its defaults, recursively.
 *
 * Hydra's order is the list's order, with `_self_` naming the file on screen. A list with
 * no `_self_` means the file is composed last, which is Hydra's default, so a value in the
 * file on screen wins over the same key in a defaults entry. That is the rule the bindings
 * panel exists to show honestly: `horizon: 16` can arrive from a file that is not on screen.
 */
async function composeFile(
  file: string,
  text: string | undefined,
  seen: ReadonlySet<string>,
  depth: number,
): Promise<Composition> {
  const source = text ?? (await readFile(file, 'utf8'));
  const loaded = parseInto(file, source);
  const nextSeen = new Set(seen);
  nextSeen.add(path.resolve(file));

  const rawDefaults = loaded.tree['defaults'];
  const plans = Array.isArray(rawDefaults) ? parseDefaults(rawDefaults) : [];
  const hasSelf = plans.some((plan) => plan.self);
  const order: DefaultsPlan[] = hasSelf
    ? plans
    : [...plans, { key: '_self_', group: null, name: null, optional: false, self: true }];

  let tree: Tree = {};
  let origins = new Map<string, Origin>();
  const files: string[] = [];
  const defaults: DefaultsEntry[] = [];

  const selfOrigins = new Map<string, Origin>();
  for (const [at, line] of loaded.lines) {
    selfOrigins.set(at, { file, line, via: null });
  }

  const applySelf = (): void => {
    tree = mergeTrees(tree, loaded.tree);
    origins = mergeOrigins(origins, selfOrigins);
    files.push(file);
  };

  for (const plan of order) {
    if (plan.self) {
      applySelf();
      defaults.push({ key: '_self_', file, reason: null, contributed: 0 });
      continue;
    }
    if (plan.name === null) {
      defaults.push({
        key: plan.key,
        file: null,
        reason: 'the entry names a group with no file chosen, which this resolver does not follow yet',
        contributed: 0,
      });
      continue;
    }
    if (depth >= MAX_DEFAULTS_DEPTH) {
      defaults.push({
        key: plan.key,
        file: null,
        reason: `the defaults chain is deeper than ${MAX_DEFAULTS_DEPTH} files, so it was not followed further`,
        contributed: 0,
      });
      continue;
    }
    const resolved = await loadFirst(file, plan);
    if (resolved === null) {
      defaults.push({
        key: plan.key,
        file: null,
        reason: plan.optional
          ? 'optional, and this folder has no such file'
          : 'no such file in the folder Hydra would search for this entry',
        contributed: 0,
      });
      continue;
    }
    const absolute = path.resolve(resolved);
    if (nextSeen.has(absolute)) {
      defaults.push({
        key: plan.key,
        file: absolute,
        reason: 'already composed above, so it was not composed twice',
        contributed: 0,
      });
      continue;
    }
    const nested = await composeFile(absolute, undefined, nextSeen, depth + 1);
    /**
     * Hydra's package rule: a group entry puts the file's keys under the group unless the
     * file declares `# @package _global_`. That is why `task: real_pusht_image` fills
     * `task.name`, and it is the reason `task_name: ${task.name}` can resolve at all.
     */
    const packageGroup = plan.group === null || nested.globalPackage ? null : plan.group;
    tree = mergeTrees(tree, packageGroup === null ? nested.tree : { [packageGroup]: nested.tree });
    const via = plan.key;
    const prefix = packageGroup === null ? '' : `${packageGroup}.`;
    origins = mergeOrigins(
      origins,
      new Map(
        [...nested.origins].map(([at, origin]) => [
          `${prefix}${at}`,
          { ...origin, via: origin.via ?? via },
        ]),
      ),
    );
    files.push(...nested.files.filter((entry) => !files.includes(entry)));
    defaults.push({ key: plan.key, file: absolute, reason: null, contributed: 0 });
  }

  return { tree, origins, files: [...new Set(files)], defaults, globalPackage: loaded.globalPackage };
}

function flatten(tree: Tree, prefix = ''): { path: string; value: unknown }[] {
  const entries: { path: string; value: unknown }[] = [];
  for (const [key, value] of Object.entries(tree)) {
    if (key === 'defaults') continue;
    const at = prefix === '' ? key : `${prefix}.${key}`;
    if (isTree(value)) entries.push(...flatten(value, at));
    else entries.push({ path: at, value });
  }
  return entries;
}

function lookup(tree: Tree, dotted: string): unknown {
  let at: unknown = tree;
  for (const part of dotted.split('.')) {
    if (!isTree(at) || !(part in at)) return undefined;
    at = at[part];
  }
  return at;
}

/** A Hydra custom resolver (`${eval:…}`, `${oc.env:…}`) is run time, not this resolver. */
function customResolver(expression: string): string | null {
  const colon = expression.indexOf(':');
  if (colon <= 0) return null;
  const head = expression.slice(0, colon).trim();
  if (!head.includes('.') && /^[A-Za-z_][\w.]*$/.test(head)) {
    return `\`\${${expression}}\` is a Hydra resolver, evaluated at run time rather than here`;
  }
  return null;
}

interface Resolution {
  readonly value: string | null;
  readonly used: readonly string[];
  readonly reason: string | null;
  /** True when the reason is a run-time resolver rather than a value this resolver lost. */
  readonly deferred: boolean;
}

function resolveInterpolation(raw: string, tree: Tree, depth = 0): Resolution {
  const used: string[] = [];
  let reason: string | null = null;
  let deferred = false;
  if (!raw.includes('${')) return { value: raw, used, reason: null, deferred: false };
  if (depth > 6) {
    return { value: null, used, reason: 'the interpolation refers back to itself', deferred: false };
  }
  const resolved = raw.replace(/\$\{([^}]*)\}/g, (_match, expression: string) => {
    used.push(`\${${expression}}`);
    const custom = customResolver(expression);
    if (custom !== null) {
      reason = custom;
      deferred = true;
      return '';
    }
    const target = lookup(tree, expression.trim());
    if (target === undefined) {
      reason = `no key \`${expression.trim()}\` in the composed config, so this value has nothing to point at`;
      return '';
    }
    const rendered = render(target) ?? '';
    if (rendered.includes('${')) {
      const nested = resolveInterpolation(rendered, tree, depth + 1);
      if (nested.reason !== null) reason = nested.reason;
      used.push(...nested.used);
      return nested.value ?? '';
    }
    return rendered;
  });
  if (reason !== null) return { value: null, used, reason, deferred };
  return { value: resolved, used, reason: null, deferred: false };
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

export async function composeConfig(options: ComposeOptions): Promise<ComposedConfig> {
  const composition = await composeFile(options.file, options.text, new Set(), 0);
  const cli = parseCli(options.cli ?? []);
  const env = options.env ?? {};
  const entries: MutableEntry[] = [];

  for (const leaf of flatten(composition.tree)) {
    const raw = render(leaf.value);
    const origin = composition.origins.get(leaf.path) ?? null;
    entries.push({
      path: leaf.path,
      fileValue: raw,
      resolvedValue: raw,
      source: raw !== null && raw.includes('${') ? 'interpolation' : 'file',
      origin: origin === null || origin.via === null ? null : origin.via,
      sourceFile: origin?.file ?? options.file,
      sourceLine: origin?.line ?? null,
      unresolvedReason: null,
      deferred: false,
    });
  }

  /**
   * The command line and the environment are applied to the tree as well as to the row.
   * Hydra resolves `${n_obs_steps}` against the value the run uses, so a flag that moves a
   * key has to move every interpolation that reads it; a panel that printed the file's 2
   * beside a flag's 4 would be describing a config nobody will run.
   */
  const valueTree = structuredClone(composition.tree) as Tree;
  const assign = (dotted: string, value: unknown): void => {
    const parts = dotted.split('.');
    let at: unknown = valueTree;
    for (const part of parts.slice(0, -1)) {
      if (!isTree(at) || !(part in at)) return;
      at = at[part];
    }
    const last = parts.at(-1);
    if (last !== undefined && isTree(at)) at[last] = value;
  };

  for (const entry of entries) {
    const leaf = entry.path.split('.').at(-1) ?? entry.path;
    const envKey = `KEPLER_${entry.path.replace(/\./g, '_').toUpperCase()}`;
    const envFallback = `KEPLER_${leaf.toUpperCase()}`;
    const exactCli = cli.get(entry.path);
    const cliHit = exactCli ?? cli.get(leaf);
    /**
     * A bare leaf name is how the change panel has always matched a flag, and it is kept
     * here. It is not applied to an interpolation by leaf name, though: `--horizon 32`
     * moves the root key, and `${horizon}` follows it through the tree. Marking the
     * interpolation itself as the flag's would name the wrong thing as its cause.
     */
    if (cliHit !== undefined && (exactCli !== undefined || !(entry.fileValue ?? '').includes('${'))) {
      entry.source = 'cli';
      entry.resolvedValue = cliHit;
      entry.origin = `--${exactCli !== undefined ? entry.path : leaf}`;
      assign(entry.path, cliHit);
      continue;
    }
    if ((env[envKey] !== undefined || env[envFallback] !== undefined) && !(entry.fileValue ?? '').includes('${')) {
      entry.source = 'env';
      entry.resolvedValue = env[envKey] ?? env[envFallback]!;
      entry.origin = env[envKey] !== undefined ? envKey : envFallback;
      assign(entry.path, entry.resolvedValue);
    }
  }

  for (const entry of entries) {
    if (entry.fileValue === null || !entry.fileValue.includes('${')) continue;
    if (entry.source === 'cli' || entry.source === 'env') continue;
    const resolution = resolveInterpolation(entry.fileValue, valueTree);
    entry.resolvedValue = resolution.reason !== null ? null : resolution.value;
    entry.source = 'interpolation';
    entry.origin = resolution.used.length === 0 ? null : resolution.used.join(' ');
    entry.unresolvedReason = resolution.reason;
    entry.deferred = resolution.deferred;
  }

  const unresolved = entries
    .filter(
      (entry) =>
        entry.unresolvedReason !== null && entry.unresolvedReason !== undefined && entry.deferred !== true,
    )
    .map((entry) => entry.path);
  const deferred = entries.filter((entry) => entry.deferred === true).map((entry) => entry.path);

  const roots =
    options.roots ?? [path.dirname(options.file), path.resolve(path.dirname(options.file), '../..')];
  const targets: TargetResolution[] = [];
  for (const entry of entries) {
    const leaf = entry.path.split('.').at(-1);
    if (leaf !== '_target_' || entry.fileValue === null) continue;
    const target = entry.resolvedValue ?? entry.fileValue;
    const { module, symbol } = splitTarget(target);
    const found = (await locateSymbol(roots, module, symbol)) ?? (await scanForSymbol(roots, symbol));
    targets.push({
      path: entry.path,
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

  const defaults: DefaultsEntry[] = composition.defaults.map((entry) => {
    if (entry.file === null) return entry;
    const contributed = entries.filter(
      (value) => value.sourceFile === entry.file && value.sourceFile !== options.file,
    ).length;
    return { ...entry, contributed: entry.key === '_self_' ? entries.filter((value) => value.sourceFile === options.file).length : contributed };
  });

  return {
    file: options.file,
    entries,
    targets,
    unresolved,
    deferred,
    defaults,
    files: composition.files.length === 0 ? [options.file] : composition.files,
  };
}

export type { ConfigSource };
