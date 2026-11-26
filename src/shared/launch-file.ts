/**
 * A launch file: a config with a worse dialect.
 *
 * ROS 2 launch XML is small, and the interesting part is not the tags — it is the substitutions.
 * `$(find pkg)` names a package by name and resolves through the workspace's own `package.xml` files,
 * `$(arg name)` names a value that may come from the file, from the thing that included it, or from
 * nowhere at all, and `<include>` hands arguments to another file that has to declare them. That is why
 * `roslaunch` failures are so often a missing argument named against a file nobody opened.
 *
 * This module reads the subset a checker can be sure about: `<arg>`, `<include>`, and every attribute
 * that carries a `$( … )`. It is a scanner rather than a general XML parser, and it says so — a piece of
 * XML it does not understand is not validated, not silently passed.
 */

export interface LaunchArg {
  readonly name: string;
  /** The default, or null when the file requires it from whoever includes it. */
  readonly defaultValue: string | null;
  readonly line: number;
}

export interface LaunchInclude {
  /** The file as written, before substitution. */
  readonly file: string;
  /** The arguments handed to it, as written. */
  readonly args: Readonly<Record<string, string>>;
  readonly line: number;
}

export type SubstitutionKind = 'find' | 'arg' | 'env' | 'other';

export interface LaunchSubstitution {
  /** The whole text, `$(find nav2_bringup)`. */
  readonly raw: string;
  readonly kind: SubstitutionKind;
  /** What is inside the call: the package, the argument, the variable. */
  readonly value: string;
  readonly line: number;
}

export interface LaunchFile {
  readonly path: string;
  readonly args: readonly LaunchArg[];
  readonly includes: readonly LaunchInclude[];
  readonly substitutions: readonly LaunchSubstitution[];
}

/** One attribute, with the line it started on. */
interface Attribute {
  readonly name: string;
  readonly value: string;
  readonly line: number;
}

/** Every `<tag …>` in the text, skipping comments, with the line each one starts on. */
function tags(text: string): { name: string; attributes: readonly Attribute[]; line: number }[] {
  const found: { name: string; attributes: readonly Attribute[]; line: number }[] = [];
  const withoutComments = text.replace(/<!--[\s\S]*?-->/g, (comment) => comment.replace(/[^\n]/g, ' '));
  const pattern = /<([A-Za-z_][\w.:-]*)((?:\s+[\w.:-]+\s*=\s*"[^"]*")*)\s*\/?>/g;
  for (const match of withoutComments.matchAll(pattern)) {
    const name = match[1] ?? '';
    const line = withoutComments.slice(0, match.index ?? 0).split('\n').length;
    const attributes: Attribute[] = [];
    for (const attribute of (match[2] ?? '').matchAll(/([\w.:-]+)\s*=\s*"([^"]*)"/g)) {
      attributes.push({ name: attribute[1] ?? '', value: attribute[2] ?? '', line });
    }
    found.push({ name, attributes, line });
  }
  return found;
}

/**
 * The `<arg name="…" value="…"/>` children of the first `<include>` at a given line.
 *
 * ROS passes an included file's arguments this way rather than as attributes on the tag, which is the
 * detail a reader written from memory gets wrong and a person debugging `roslaunch` cannot see.
 */
function childArgs(text: string, line: number): { name: string; value: string }[] {
  const withoutComments = text.replace(/<!--[\s\S]*?-->/g, (comment) => comment.replace(/[^\n]/g, ' '));
  const lines = withoutComments.split('\n');
  const start = lines.slice(0, Math.max(0, line - 1)).join('\n').length;
  const opened = withoutComments.indexOf('<include', start);
  if (opened === -1) return [];
  const closed = withoutComments.indexOf('</include>', opened);
  const block = closed === -1 ? '' : withoutComments.slice(opened, closed);
  const args: { name: string; value: string }[] = [];
  for (const match of block.matchAll(/<arg\s+([^>]*)\/?>/g)) {
    const attributes = match[1] ?? '';
    const name = /name\s*=\s*"([^"]*)"/.exec(attributes)?.[1];
    const value = /(?:value|default)\s*=\s*"([^"]*)"/.exec(attributes)?.[1];
    if (name !== undefined && value !== undefined) args.push({ name, value });
  }
  return args;
}

const SUBSTITUTION = /\$\(([a-z_]+)\s+([^)]*)\)/g;

/** Every substitution in every attribute value, in the order they appear. */
function substitutionsOf(path: string, text: string): LaunchSubstitution[] {
  const found: LaunchSubstitution[] = [];
  const withoutComments = text.replace(/<!--[\s\S]*?-->/g, (comment) => comment.replace(/[^\n]/g, ' '));
  for (const match of withoutComments.matchAll(SUBSTITUTION)) {
    const call = match[1] ?? '';
    const value = (match[2] ?? '').trim();
    const line = withoutComments.slice(0, match.index ?? 0).split('\n').length;
    const kind: SubstitutionKind = call === 'find' ? 'find' : call === 'arg' ? 'arg' : call === 'env' ? 'env' : 'other';
    found.push({ raw: match[0], kind, value, line });
  }
  return found;
}

export function readLaunchFile(text: string, file: string): LaunchFile {
  const args: LaunchArg[] = [];
  const includes: LaunchInclude[] = [];
  /**
   * An `<arg>` inside an `<include>` is that include's argument, never a declaration of this file. Without
   * this the file's own argument list grows every time it includes something, and the checker then thinks
   * an argument is declared when nothing declares it.
   */
  const insideInclude = (line: number): boolean => {
    const lines = text.split('\n');
    let depth = 0;
    for (let index = 0; index < line - 1 && index < lines.length; index += 1) {
      const text = lines[index] ?? '';
      if (/<include\b[^>]*\/?>/.test(text) && !/<\/include>/.test(text)) {
        const selfClosing = /<include\b[^>]*\/>/.test(text);
        if (!selfClosing) depth += 1;
      }
      if (/<\/include>/.test(text) && depth > 0) depth -= 1;
    }
    return depth > 0;
  };
  for (const tag of tags(text)) {
    if (tag.name === 'arg' && !insideInclude(tag.line)) {
      const name = tag.attributes.find((attribute) => attribute.name === 'name');
      const value = tag.attributes.find((attribute) => attribute.name === 'default');
      if (name === undefined) continue;
      args.push({ name: name.value, defaultValue: value?.value ?? null, line: tag.line });
    }
    if (tag.name === 'include') {
      const target = tag.attributes.find((attribute) => attribute.name === 'file');
      if (target === undefined) continue;
      const handed: Record<string, string> = {};
      /** ROS 2 launch passes an included file's arguments as child `<arg name value/>` tags. */
      for (const child of childArgs(text, tag.line)) handed[child.name] = child.value;
      includes.push({ file: target.value, args: handed, line: tag.line });
    }
  }
  return { path: file, args, includes, substitutions: substitutionsOf(file, text) };
}
