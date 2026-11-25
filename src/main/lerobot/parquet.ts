import { open } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { parquetMetadata, parquetReadObjects, type AsyncBuffer, type SchemaElement } from 'hyparquet';

/**
 * A parquet file read by byte range, so reading a footer costs a few kilobytes
 * rather than the whole file. Every chunk in a v3 dataset is opened this way; a
 * four hundred file dataset does not get read twice.
 */
export interface ParquetHandle extends AsyncBuffer {
  close(): Promise<void>;
}

const handleCache = new Map<string, Promise<FileHandle>>();

async function handleFor(path: string): Promise<FileHandle> {
  let pending = handleCache.get(path);
  if (!pending) {
    pending = open(path, 'r');
    handleCache.set(path, pending);
  }
  return pending;
}

export async function closeParquet(path: string): Promise<void> {
  const pending = handleCache.get(path);
  if (!pending) return;
  handleCache.delete(path);
  const handle = await pending;
  await handle.close();
}

export async function closeAll(): Promise<void> {
  await Promise.all([...handleCache.keys()].map((path) => closeParquet(path)));
}

export async function openParquet(path: string): Promise<ParquetHandle> {
  const handle = await handleFor(path);
  const { size } = await handle.stat();
  return {
    byteLength: size,
    async slice(start: number, end?: number): Promise<ArrayBuffer> {
      const stop = end === undefined ? size : Math.min(end, size);
      const length = Math.max(0, stop - start);
      const buffer = Buffer.allocUnsafe(length);
      if (length > 0) {
        await handle.read(buffer, 0, length, start);
      }
      return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + length);
    },
    close: () => closeParquet(path),
  };
}

export async function parquetRowCount(path: string): Promise<number> {
  const file = await openParquet(path);
  const metadata = parquetMetadata(await file.slice(0, file.byteLength));
  return Number(metadata.num_rows);
}

export async function readParquetRows(
  path: string,
  columns?: readonly string[],
  window?: { readonly start: number; readonly end: number },
): Promise<Record<string, unknown>[]> {
  const file = await openParquet(path);
  const rows = await parquetReadObjects({
    file,
    ...(columns ? { columns: [...columns] } : {}),
    ...(window ? { rowStart: window.start, rowEnd: window.end } : {}),
  });
  return rows as Record<string, unknown>[];
}

const columnCache = new Map<string, Set<string>>();

/**
 * The columns a file actually holds. LeRobot writes different metadata schemas
 * for different exports, so a reader that asks for a column that is not there
 * gets an error rather than an empty value; it asks first instead.
 */
export async function parquetColumns(filePath: string): Promise<Set<string>> {
  const cached = columnCache.get(filePath);
  if (cached) return cached;
  const file = await openParquet(filePath);
  const metadata = parquetMetadata(await file.slice(0, file.byteLength));
  const names = (metadata.schema as SchemaElement[])
    .map((element) => element.name)
    .filter((name): name is string => typeof name === 'string' && name.length > 0);
  const columns = new Set(names);
  columnCache.set(filePath, columns);
  return columns;
}

export function hasColumn(columns: ReadonlySet<string>, name: string): boolean {
  if (columns.has(name)) return true;
  const prefix = `${name}/`;
  for (const column of columns) {
    if (column.startsWith(prefix)) return true;
  }
  return false;
}

/** BigInt arrives from INT64 columns and is converted once, at the edge. */
export function toNumber(value: unknown): number {
  if (typeof value === 'bigint') return Number(value);
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && value.trim() !== '') return Number(value);
  return Number.NaN;
}

export function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => String(entry));
}
