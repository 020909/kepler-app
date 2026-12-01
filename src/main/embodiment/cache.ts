/**
 * Parsed embodiments, cached by the hash of their bytes.
 *
 * Re-reading a four-hundred-line MJCF on every panel open is wasteful, and caching by path is the
 * classic way to serve a stale robot after a pull. The key is the file's own bytes, so an edit is a
 * miss and two files with the same content are one entry. The write is a rename, so a crash leaves
 * the old entry rather than half a JSON document, and a corrupt entry is a miss rather than a
 * crash: a cache is allowed to be wrong about speed, never about correctness.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Embodiment } from '../../shared/embodiment/types.ts';
import { loadMjcfFile } from './mjcf-builtins.ts';

/** The hash a cache key is made of: sha256 over the file's UTF-8 bytes. */
export function sourceHash(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export class EmbodimentCache {
  readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
  }

  file(hash: string): string {
    return path.join(this.dir, `embodiment-${hash}.json`);
  }

  /** The cached embodiment for this hash, or null when it is absent, unreadable or another schema. */
  read(hash: string): Embodiment | null {
    try {
      const parsed = JSON.parse(readFileSync(this.file(hash), 'utf8')) as Embodiment;
      return parsed.schema === 'kepler.embodiment.v1' ? parsed : null;
    } catch {
      return null;
    }
  }

  /** Write atomically: a temp file in the same directory, then a rename over the target. */
  write(hash: string, embodiment: Embodiment): void {
    mkdirSync(this.dir, { recursive: true });
    const target = this.file(hash);
    const temporary = `${target}.${process.pid}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(embodiment, null, 2)}\n`);
    renameSync(temporary, target);
  }
}

/** Parse one MJCF through the cache, or return null when the path is outside its root. */
export function loadMjcfCached(options: {
  readonly root: string;
  readonly relative: string;
  readonly kind?: Embodiment['kind'];
  readonly cacheDir: string;
}): Embodiment | null {
  const base = path.resolve(options.root);
  const file = path.resolve(base, options.relative);
  const relative = path.relative(base, file);
  if (relative.startsWith('..') || path.isAbsolute(relative)) return null;
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return null;
  }
  const hash = sourceHash(text);
  const cache = new EmbodimentCache(options.cacheDir);
  const hit = cache.read(hash);
  if (hit !== null) return hit;
  const parsed = loadMjcfFile(base, relative, options.kind ?? 'other');
  if (parsed === null) return null;
  cache.write(hash, parsed);
  return parsed;
}
