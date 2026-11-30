/**
 * Reading a project: one file with its line numbers, the tree as a glob, and a grep.
 *
 * Every read is bounded and every refusal names its bound. A file past the cap is refused with
 * the number in the sentence rather than truncated without comment, because an answer that looks
 * complete and is not is the failure this build has paid for most often. A binary file is refused
 * with what it is, read from its own first bytes, because "binary" is a classification and a
 * person holding a PNG would rather be told the name of the format.
 *
 * Every path is resolved against the project root and checked after symlinks. A read is a read:
 * it may not reach `~/.ssh` because the agent asked nicely.
 */
import { open, readdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import type {
  CodeGlobResult,
  CodeGrepResult,
  CodeReadResult,
  CodeRefusal,
} from '../../shared/code.ts';

/** How much text one read returns. Named in the refusal, so it is a number a person can quote. */
export const READ_BYTES = 1_000_000;

/** How much of one file a search reads, so a grep over a 500 MB log stays a fourth of a second. */
export const GREP_FILE_BYTES = 512 * 1024;

export const GLOB_RESULTS = 500;

export const GREP_HITS = 200;

const SCAN_LIMIT = 20_000;

const SKIP = new Set([
  '.git',
  '.hg',
  '.svn',
  'node_modules',
  'venv',
  '.mypy_cache',
  '.pytest_cache',
  '.cache',
  'dist',
  'build',
  'out',
  'target',
  '.next',
  '__pycache__',
]);

export class OutsideRoot extends Error {
  constructor(readonly file: string) {
    super(`${file} is outside the project`);
  }
}

export async function resolveRoot(root: string): Promise<string> {
  const resolved = await realpath(path.resolve(root));
  const info = await stat(resolved);
  if (!info.isDirectory()) throw new Error(`${root} is not a folder`);
  return resolved;
}

function inside(base: string, target: string): boolean {
  return target === base || target.startsWith(base + path.sep);
}

/**
 * The real path of a project file. Missing files are allowed only when `allowMissing`, and then
 * the deepest existing folder is resolved, so a create cannot be talked into writing outside.
 */
export async function resolveInside(base: string, file: string, allowMissing: boolean): Promise<string> {
  const target = path.resolve(base, file);
  if (allowMissing) {
    const folder = await realpath(path.dirname(target)).catch(() => null);
    if (folder === null || !inside(base, folder)) throw new OutsideRoot(file);
    return path.join(folder, path.basename(target));
  }
  const resolved = await realpath(target).catch(() => null);
  if (resolved === null) throw new OutsideRoot(file);
  if (!inside(base, resolved) || resolved === base) throw new OutsideRoot(file);
  return resolved;
}

export function relative(base: string, file: string): string {
  return path.relative(base, file).split(path.sep).join('/');
}

/** What a file's first bytes say it is. Ordered: the first whose signature matches wins. */
const SIGNATURES: readonly { readonly name: string; readonly bytes: readonly number[]; readonly at?: number }[] = [
  { name: 'a PNG image', bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { name: 'a JPEG image', bytes: [0xff, 0xd8, 0xff] },
  { name: 'a GIF image', bytes: [0x47, 0x49, 0x46, 0x38] },
  { name: 'a PDF document', bytes: [0x25, 0x50, 0x44, 0x46] },
  { name: 'a SQLite database', bytes: [...Buffer.from('SQLite format 3\u0000', 'utf8')] },
  { name: 'a Parquet file', bytes: [0x50, 0x41, 0x52, 0x31] },
  { name: 'a zip archive', bytes: [0x50, 0x4b, 0x03, 0x04] },
  { name: 'a gzip archive', bytes: [0x1f, 0x8b] },
  { name: 'a Mach-O executable', bytes: [0xcf, 0xfa, 0xed, 0xfe] },
  { name: 'an ELF executable', bytes: [0x7f, 0x45, 0x4c, 0x46] },
];

export function formatOf(head: Buffer): { name: string; why: string } | null {
  for (const signature of SIGNATURES) {
    if (head.length < signature.bytes.length) continue;
    if (signature.bytes.every((byte, index) => head[index] === byte)) {
      return { name: signature.name, why: 'its first bytes are the format signature' };
    }
  }
  // ISO BMFF: a size word then `ftyp`, which is every mp4 and every HEIC this product opens.
  if (head.length > 12 && head.subarray(4, 8).toString('latin1') === 'ftyp') {
    const brand = head.subarray(8, 12).toString('latin1');
    return { name: brand.startsWith('qt') ? 'a QuickTime movie' : 'an MP4 video', why: `its first box is \`ftyp${brand}\`` };
  }
  if (head.length > 4 && head.subarray(0, 4).toString('latin1') === 'RIFF') {
    const kind = head.subarray(8, 12).toString('latin1');
    return { name: kind === 'WEBP' ? 'a WebP image' : 'a RIFF container', why: `its header says RIFF/${kind}` };
  }
  const nul = head.indexOf(0);
  if (nul !== -1) {
    return { name: 'a binary file', why: `it holds a zero byte at offset ${nul}, which no text encoding writes` };
  }
  return null;
}

/** A text file's bytes, or the refusal that names what it is instead. */
export async function readTextFile(
  resolved: string,
  base: string,
  limitBytes: number,
): Promise<{ ok: true; text: string; bytes: number } | CodeRefusal> {
  const info = await stat(resolved).catch(() => null);
  if (info === null || !info.isFile()) {
    return { ok: false, code: 'not-a-file', sentence: `${relative(base, resolved)} is not a file in this project` };
  }
  const handle = await open(resolved, 'r');
  try {
    const head = Buffer.alloc(Math.min(8192, info.size));
    await handle.read(head, 0, head.length, 0);
    const format = formatOf(head);
    const decoder = new TextDecoder('utf-8', { fatal: true });
    /**
     * The probe stops three bytes short of the head: a multi-byte character cut at the boundary
     * would fail a strict decode, and a UTF-8 file reported as binary because of where the
     * reader stopped is the kind of false absence that has cost this build a day.
     */
    try {
      decoder.decode(head.subarray(0, Math.max(0, head.length - 3)));
    } catch {
      return {
        ok: false,
        code: 'binary',
        sentence: `${relative(base, resolved)} is ${format === null ? 'not text this reader can decode' : `${format.name} — ${format.why}`}, and this reader returns text; the bytes are not shown, because a transcript of mojibake is worse than a sentence.`,
      };
    }
    if (format !== null) {
      return {
        ok: false,
        code: 'binary',
        sentence: `${relative(base, resolved)} is ${format.name} — ${format.why} — and this reader returns text files only.`,
      };
    }
    const bytes = Math.min(info.size, limitBytes);
    if (info.size > limitBytes) {
      return {
        ok: false,
        code: 'too-large',
        sentence: `${relative(base, resolved)} is ${(info.size / 1_000_000).toFixed(1)} MB and this reader returns ${(limitBytes / 1_000_000).toFixed(1)} MB at a time; ask for a slice with an offset and a limit.`,
      };
    }
    const buffer = Buffer.alloc(bytes);
    await handle.read(buffer, 0, bytes, 0);
    return { ok: true, text: decoder.decode(buffer), bytes };
  } finally {
    await handle.close();
  }
}

/** The reader the agent calls: line numbers, a slice, and a stated reason for stopping. */
export async function readFile(root: string, file: string, offset = 1, limit?: number): Promise<CodeReadResult> {
  let base: string;
  let resolved: string;
  try {
    base = await resolveRoot(root);
    resolved = await resolveInside(base, file, false);
  } catch (error) {
    return {
      ok: false,
      code: 'outside-root',
      sentence:
        error instanceof OutsideRoot
          ? `${file} is not a file in this project, and this reader only reads inside the folder the window has open.`
          : `this reader needs a folder to read; ${root} could not be opened.`,
    };
  }
  const read = await readTextFile(resolved, base, READ_BYTES);
  if (!read.ok) return read;
  const all = read.text.split('\n');
  if (all.length > 1 && all[all.length - 1] === '') all.pop();
  const start = Math.max(1, Math.floor(offset));
  const wanted = limit === undefined ? all.length : Math.max(0, Math.floor(limit));
  const slice = all.slice(start - 1, start - 1 + wanted);
  const truncated = start - 1 + slice.length < all.length;
  return {
    ok: true,
    file: relative(base, resolved),
    bytes: read.bytes,
    totalLines: all.length,
    lines: slice.map((text, index) => ({ n: start + index, text })),
    truncated,
    stoppedBy: truncated ? 'limit' : 'end',
  };
}

/** A glob's pattern as a matcher over project relative paths. `**` crosses folders, `*` does not. */
export function matcher(pattern: string): RegExp {
  let source = '';
  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern[index]!;
    if (char === '*') {
      if (pattern[index + 1] === '*') {
        index += 1;
        if (pattern[index + 1] === '/') {
          index += 1;
          source += '(?:[^/]+/)*';
        } else {
          source += '.*';
        }
      } else source += '[^/]*';
      continue;
    }
    if (char === '?') {
      source += '[^/]';
      continue;
    }
    source += char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${source}$`);
}

/** Every file under the root, as project relative paths, in one walk shared by glob and grep. */
export async function walk(base: string): Promise<{ files: string[]; truncated: boolean }> {
  const files: string[] = [];
  let truncated = false;
  const visit = async (folder: string): Promise<void> => {
    if (truncated) return;
    const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (truncated) return;
      if (entry.name.startsWith('.') || SKIP.has(entry.name)) continue;
      const full = path.join(folder, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) await visit(full);
      else if (entry.isFile()) {
        files.push(relative(base, full));
        if (files.length >= SCAN_LIMIT) truncated = true;
      }
    }
  };
  await visit(base);
  return { files, truncated };
}

export async function glob(root: string, pattern: string, limit = GLOB_RESULTS): Promise<CodeGlobResult> {
  let base: string;
  try {
    base = await resolveRoot(root);
  } catch {
    return { ok: false, code: 'not-a-file', sentence: `this reader needs a folder; ${root} could not be opened.` };
  }
  if (pattern.trim() === '') {
    return { ok: false, code: 'bad-pattern', sentence: 'a glob needs a pattern; an empty one would list the whole tree and this call has no answer for that.' };
  }
  const match = matcher(pattern);
  const scanned = await walk(base);
  const matches = scanned.files.filter((file) => match.test(file));
  const wanted = Math.max(1, Math.floor(limit));
  return {
    ok: true,
    matches: matches.slice(0, wanted),
    scanned: scanned.files.length,
    truncated: matches.length > wanted || scanned.truncated,
  };
}

export async function grep(
  root: string,
  request: { pattern: string; filePattern?: string; ignoreCase?: boolean; limit?: number },
): Promise<CodeGrepResult> {
  let base: string;
  try {
    base = await resolveRoot(root);
  } catch {
    return { ok: false, code: 'not-a-file', sentence: `this reader needs a folder; ${root} could not be opened.` };
  }
  let expression: RegExp;
  try {
    expression = new RegExp(request.pattern, request.ignoreCase === true ? 'i' : '');
  } catch (error) {
    return {
      ok: false,
      code: 'bad-pattern',
      sentence: `\`${request.pattern}\` is not a regular expression: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  const pathMatch = request.filePattern === undefined ? null : matcher(request.filePattern);
  const scanned = await walk(base);
  const candidates = scanned.files.filter((file) => pathMatch === null || pathMatch.test(file));
  const hits: { file: string; line: number; text: string }[] = [];
  const skipped: string[] = [];
  const wanted = Math.max(1, Math.floor(request.limit ?? GREP_HITS));
  for (const file of candidates) {
    if (hits.length >= wanted) break;
    const resolved = path.join(base, file);
    const read = await readTextFile(resolved, base, GREP_FILE_BYTES);
    if (!read.ok) {
      skipped.push(file);
      continue;
    }
    const lines = read.text.split('\n');
    for (let index = 0; index < lines.length; index += 1) {
      const text = lines[index]!;
      if (!expression.test(text)) continue;
      hits.push({ file, line: index + 1, text: text.length > 400 ? `${text.slice(0, 400)}…` : text });
      if (hits.length >= wanted) break;
    }
  }
  return { ok: true, hits, scanned: candidates.length, skipped, truncated: hits.length >= wanted };
}
