/**
 * Reading a config file the window has open, so a person can edit it rather than retype it.
 *
 * The composer needs the text a change starts from, and the application had no way to read one:
 * a surface could name a path and the resolver would compose bands from text nobody had seen. This
 * is a read, not a write, and it is bounded twice — to the folder the window has open, and to a
 * size a config file plausibly is — because a channel that reads any path a renderer names is a
 * channel that reads somebody's keys.
 */
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

export interface ConfigReadRequest {
  /** The folder the window has open. The file must be inside it. */
  readonly root: string;
  /** The file, relative to that folder. */
  readonly file: string;
}

/** A text file is not a dataset: anything past this is not a config this surface should load. */
const MAX_BYTES = 512 * 1024;

export async function readConfigText(request: ConfigReadRequest): Promise<string> {
  const root = path.resolve(request.root);
  const target = path.resolve(root, request.file);
  if (target !== root && !target.startsWith(`${root}${path.sep}`)) {
    throw new Error(
      `${request.file} is outside the folder this window has open, so it is not read: a config is loaded from the folder the numbers beside it came from`,
    );
  }
  const stats = await stat(target).catch(() => null);
  if (stats === null) throw new Error(`there is no file at ${target}`);
  if (!stats.isFile()) throw new Error(`${target} is a folder, not a file`);
  if (stats.size > MAX_BYTES) {
    throw new Error(`${target} is ${Math.round(stats.size / 1024)} kB, and this panel loads files up to ${MAX_BYTES / 1024} kB`);
  }
  return readFile(target, 'utf8');
}
