import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';

const PLACEHOLDER = /\{(\w+):0?(\d+)d\}/g;

/** Expands a v3 path template such as data/chunk-{chunk_index:03d}/file-{file_index:03d}.parquet */
export function expandTemplate(template: string, values: Readonly<Record<string, number>>): string {
  return template.replace(PLACEHOLDER, (_match, name: string, width: string) => {
    const value = values[name];
    if (value === undefined) {
      throw new Error(`Template ${template} asks for ${name}, which was not supplied`);
    }
    return String(value).padStart(Number(width), '0');
  });
}

export interface ChunkFile {
  readonly chunk: number;
  readonly file: number;
  /** Relative to the dataset root, with forward slashes. */
  readonly path: string;
}

const CHUNK_FILE = /^chunk-(\d+)\/file-(\d+)\.parquet$/;

/**
 * Lists chunked parquet under a directory, sorted by chunk then file. A missing
 * directory is an empty list rather than an error: a dataset with no videos is a
 * dataset, not a broken one.
 */
export async function listChunkFiles(root: string, relativeDir: string): Promise<ChunkFile[]> {
  const found: ChunkFile[] = [];
  let chunks: string[];
  try {
    chunks = await readdir(path.join(root, relativeDir));
  } catch {
    return found;
  }
  for (const chunk of chunks) {
    if (!chunk.startsWith('chunk-')) continue;
    let files: string[];
    try {
      files = await readdir(path.join(root, relativeDir, chunk));
    } catch {
      continue;
    }
    for (const file of files) {
      const match = CHUNK_FILE.exec(`${chunk}/${file}`);
      if (!match) continue;
      found.push({
        chunk: Number(match[1]),
        file: Number(match[2]),
        path: `${relativeDir}/${chunk}/${file}`,
      });
    }
  }
  return found.sort((a, b) => a.chunk - b.chunk || a.file - b.file);
}

export async function fileExists(absolutePath: string): Promise<boolean> {
  try {
    const info = await stat(absolutePath);
    return info.isFile();
  } catch {
    return false;
  }
}
