/**
 * Installing a procedure, and only ever into the person's own folder.
 *
 * Three rules, and each one exists because the alternative destroys work:
 *
 * 1. **A manifest records what this application wrote.** Remove reads it, so a skill a person wrote
 *    by hand is never deleted by a button that said "Remove".
 * 2. **An existing folder that the manifest does not claim is refused, not overwritten.** Installing
 *    a pack over an edited copy would silently undo the edit.
 * 3. **A URL is GitHub or it is nothing.** The fetch is HTTPS, the host is checked before and after
 *    redirects, the body is capped while it is read rather than after, and nothing is written until
 *    the person has seen the parsed skill and confirmed it.
 *
 * The manifest is a file beside the folders, not inside one: the library lists directories, so a
 * file there is invisible to it and a skill id can never collide with it.
 */
import { mkdir, readdir, readFile, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  isSkillId,
  parseSkill,
  type InstalledSkillView,
  type SkillInstallResult,
  type SkillPackView,
  type SkillPacksView,
  type SkillUrlReview,
  type SkillView,
} from '../../shared/skills.ts';
import { PACK_SOURCE, SKILL_PACKS, SKILL_URL_LIMIT, packById } from '../../shared/skill-packs.ts';

/** The manifest's file name, beside the installed folders rather than inside one. */
export const SKILL_MANIFEST = 'manifest.json';

/** A review that cannot answer in fifteen seconds is not a preview; it is a hung button. */
const SKILL_URL_TIMEOUT_MS = 15_000;

interface Manifest {
  readonly version: 1;
  readonly skills: readonly InstalledSkillView[];
}

interface InstalledSkillFile {
  readonly path: string;
  readonly prior: string | null;
  /** True when the folder did not exist before this call; only then may a rollback remove it. */
  readonly created: boolean;
}

export interface SkillInstallerOptions {
  /** `~/.kepler/skills` in production. */
  readonly user: string;
  /** Injectable so a test proves the URL rules without a network. */
  readonly fetch?: typeof fetch;
  readonly now?: () => Date;
}

export type SkillUrlResult = { readonly ok: true; readonly review: SkillUrlReview } | { readonly ok: false; readonly sentence: string };

const NO_MANIFEST: Manifest = { version: 1, skills: [] };

export class SkillInstaller {
  readonly #user: string;
  readonly #fetch: typeof fetch;
  readonly #now: () => Date;
  /**
   * The text each preview actually read, by raw URL. Install writes this text and never fetches
   * again: a file that changed between the preview and the press would otherwise install a procedure
   * nobody read, and a second fetch would also make the preview's sentence a promise it cannot keep.
   */
  readonly #reviewed = new Map<string, { readonly text: string; readonly review: SkillUrlReview }>();

  constructor(options: SkillInstallerOptions) {
    this.#user = path.resolve(options.user);
    this.#fetch = options.fetch ?? fetch;
    this.#now = options.now ?? ((): Date => new Date());
  }

  /** The packs this build offers, and what is installed in the person's folder. */
  async view(): Promise<SkillPacksView> {
    const { manifest, problem } = await this.#readManifest();
    const packs: SkillPackView[] = SKILL_PACKS.map((pack) => ({
      id: pack.id,
      title: pack.title,
      description: pack.description,
      skills: pack.skills.map((one) => one.id),
    }));
    return { packs, installed: manifest.skills, problem };
  }

  /** Install every skill in a pack, after proving all of them parse and none would overwrite a stranger. */
  async installPack(packId: string): Promise<SkillInstallResult> {
    const pack = packById(packId);
    if (pack === null) return { ok: false, sentence: `there is no pack called \`${packId}\`; this build offers ${SKILL_PACKS.map((one) => one.id).join(', ')}.` };
    const { manifest } = await this.#readManifest();
    const owned = new Set(manifest.skills.map((one) => one.id));
    const parsed: { id: string; text: string; skill: SkillView }[] = [];
    for (const one of pack.skills) {
      const target = this.#target(one.id);
      if (!target.ok) return target;
      const skill = parseSkill({ id: one.id, text: one.text, source: 'user', folder: target.path });
      if (!skill.ok) return { ok: false, sentence: skill.refusal.sentence };
      const clash = await this.#occupied(one.id);
      if (clash && !owned.has(one.id)) {
        return { ok: false, sentence: `\`${one.id}\` already exists and was not installed by this application, so the pack would overwrite your copy; edit it or remove it first.` };
      }
      parsed.push({ id: one.id, text: one.text, skill: skill.value });
    }
    const written: InstalledSkillFile[] = [];
    let next: InstalledSkillView[];
    try {
      for (const one of parsed) {
        const target = this.#target(one.id);
        if (!target.ok) return target;
        const before = await this.#snapshot(target.path);
        await mkdir(target.path, { recursive: true });
        await this.#writeAtomic(target.path, one.text);
        written.push(before);
      }
      const installedAt = this.#now().toISOString();
      next = [
        ...manifest.skills.filter((one) => !pack.skills.some((skill) => skill.id === one.id)),
        ...parsed.map((one) => ({ id: one.id, title: one.skill.title, source: PACK_SOURCE, pack: pack.id, installedAt })),
      ];
      await this.#writeManifest(next);
    } catch (error) {
      /** A failure restores each file this call replaced and removes only the folders it created. */
      await this.#rollback(written);
      throw error;
    }
    const first = parsed[0];
    return first === undefined
      ? { ok: false, sentence: `the pack \`${packId}\` has no skills, so nothing was written.` }
      : { ok: true, id: first.id, title: `${String(parsed.length)} skills from ${pack.title}`, path: path.join(this.#user, first.id) };
  }

  /** Remove a skill the manifest says this application installed, and nothing else. */
  async remove(id: string): Promise<SkillInstallResult> {
    const trimmed = id.trim();
    if (!isSkillId(trimmed)) return { ok: false, sentence: `\`${trimmed}\` is not a skill id, so there is nothing here it could name.` };
    const { manifest } = await this.#readManifest();
    const entry = manifest.skills.find((one) => one.id === trimmed);
    if (entry === undefined) {
      return { ok: false, sentence: `\`${trimmed}\` was not installed by this application, so Remove will not delete it; it is yours to edit or delete in Finder.` };
    }
    const target = this.#target(trimmed);
    if (!target.ok) return target;
    await rm(target.path, { recursive: true, force: true });
    await this.#writeManifest(manifest.skills.filter((one) => one.id !== trimmed));
    return { ok: true, id: entry.id, title: entry.title, path: target.path };
  }

  /** Fetch and parse a GitHub URL, without writing anything. */
  async reviewUrl(input: string): Promise<SkillUrlResult> {
    const reviewed = await this.#review(input);
    if (!reviewed.ok) return reviewed;
    return { ok: true, review: reviewed.review };
  }

  /**
   * One fetch, one parse, and the text that parse read.
   *
   * Install writes the text from this call rather than fetching again after the confirmation: a URL
   * that changed between the preview and the press would otherwise install a procedure nobody read.
   */
  async #review(input: string): Promise<{ readonly ok: true; readonly review: SkillUrlReview; readonly text: string } | { readonly ok: false; readonly sentence: string }> {
    const raw = rawGithubUrl(input);
    if (!raw.ok) return raw;
    const fetched = await this.#fetchSkill(raw.url);
    if (!fetched.ok) return fetched;
    const skill = parseSkill({ id: fetched.id, text: fetched.text, source: 'user', folder: path.join(this.#user, fetched.id) });
    if (!skill.ok) return { ok: false, sentence: skill.refusal.sentence };
    const value = skill.value;
    const review: SkillUrlReview = {
      url: raw.url,
      id: value.id,
      title: value.title,
      description: value.description,
      steps: value.steps.map((one) => `${String(one.index)}. ${one.text}`),
      tools: value.tools,
      sentence: `${value.title} · ${String(value.steps.length)} steps · ${value.tools.length === 0 ? 'no tools' : value.tools.join(', ')}`,
    };
    this.#reviewed.set(raw.url, { text: fetched.text, review });
    return { ok: true, text: fetched.text, review };
  }

  /** Install the reviewed skill. `confirm` is the person's second press, checked here rather than assumed. */
  async installUrl(request: { readonly url: string; readonly confirm: boolean }): Promise<SkillInstallResult> {
    if (request.confirm !== true) return { ok: false, sentence: 'nothing was written: installing a skill from a URL needs the person to confirm it after reading the preview.' };
    const raw = rawGithubUrl(request.url);
    if (!raw.ok) return raw;
    const cached = this.#reviewed.get(raw.url);
    if (cached === undefined) {
      return { ok: false, sentence: 'nothing was written: review the URL first, so the procedure that is installed is the one that was read.' };
    }
    const { manifest } = await this.#readManifest();
    const owned = new Set(manifest.skills.map((one) => one.id));
    const target = this.#target(cached.review.id);
    if (!target.ok) return target;
    if ((await this.#occupied(cached.review.id)) && !owned.has(cached.review.id)) {
      return { ok: false, sentence: `\`${cached.review.id}\` already exists and was not installed by this application, so the URL would overwrite your copy; edit it or remove it first.` };
    }
    const before = await this.#snapshot(target.path);
    await mkdir(target.path, { recursive: true });
    await this.#writeAtomic(target.path, cached.text);
    const installedAt = this.#now().toISOString();
    try {
      await this.#writeManifest([
        ...manifest.skills.filter((one) => one.id !== cached.review.id),
        { id: cached.review.id, title: cached.review.title, source: 'url', url: cached.review.url, installedAt },
      ]);
    } catch (error) {
      /** Restore the file this call replaced, or remove only the file it created. */
      await this.#rollback([before]);
      throw error;
    }
    return { ok: true, id: cached.review.id, title: cached.review.title, path: target.path };
  }

  /** What one target held before this call wrote it: the text to restore, and whether the folder was ours. */
  async #snapshot(folder: string): Promise<InstalledSkillFile> {
    const file = path.join(folder, 'SKILL.md');
    const prior = await readFile(file, 'utf8').catch(() => null);
    const created = (await readdir(folder).catch(() => null)) === null;
    return { path: folder, prior, created };
  }

  /**
   * Undo only what one failed call did. A reinstall usually replaces files the manifest already owns,
   * so deleting every target would destroy the copies the pack is supposed to keep; each file gets its
   * previous text back, and only a folder this call created is removed whole.
   */
  async #rollback(files: readonly InstalledSkillFile[]): Promise<void> {
    for (const one of [...files].reverse()) {
      if (one.prior !== null) {
        await this.#writeAtomic(one.path, one.prior).catch(() => undefined);
        continue;
      }
      await rm(path.join(one.path, 'SKILL.md'), { force: true }).catch(() => undefined);
      if (one.created) await rmdir(one.path).catch(() => undefined);
    }
  }

  /** A resolved folder for one id, or the sentence that stops a traversal before it starts. */
  #target(id: string): { readonly ok: true; readonly path: string } | { readonly ok: false; readonly sentence: string } {
    if (!isSkillId(id)) return { ok: false, sentence: `\`${id}\` is not a skill id; a skill folder is lowercase letters, digits and dashes.` };
    const resolved = path.resolve(this.#user, id);
    if (path.dirname(resolved) !== this.#user) return { ok: false, sentence: `\`${id}\` would write outside the skills folder, so nothing was written.` };
    return { ok: true, path: resolved };
  }

  async #occupied(id: string): Promise<boolean> {
    const target = this.#target(id);
    if (!target.ok) return false;
    const entries = await readdir(target.path).catch(() => null);
    return entries !== null;
  }

  async #writeAtomic(folder: string, text: string): Promise<void> {
    const file = path.join(folder, 'SKILL.md');
    const temporary = `${file}.${String(process.pid)}.tmp`;
    await writeFile(temporary, text, 'utf8');
    await rename(temporary, file);
  }

  async #writeManifest(skills: readonly InstalledSkillView[]): Promise<void> {
    const manifest: Manifest = { version: 1, skills };
    const file = path.join(this.#user, SKILL_MANIFEST);
    const temporary = `${file}.${String(process.pid)}.tmp`;
    await mkdir(this.#user, { recursive: true });
    await writeFile(temporary, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    await rename(temporary, file);
  }

  async #readManifest(): Promise<{ manifest: Manifest; problem: string | null }> {
    const text = await readFile(path.join(this.#user, SKILL_MANIFEST), 'utf8').catch(() => null);
    if (text === null) return { manifest: NO_MANIFEST, problem: null };
    try {
      const parsed = JSON.parse(text) as Partial<Manifest>;
      if (parsed.version !== 1 || !Array.isArray(parsed.skills)) throw new Error('the version or the list is not the one this build writes');
      const skills = parsed.skills.filter((one): one is InstalledSkillView => {
        if (typeof one !== 'object' || one === null) return false;
        const row = one as Partial<InstalledSkillView>;
        return (
          typeof row.id === 'string' &&
          isSkillId(row.id) &&
          typeof row.title === 'string' &&
          (row.source === 'pack' || row.source === 'url') &&
          typeof row.installedAt === 'string'
        );
      });
      return { manifest: { version: 1, skills }, problem: null };
    } catch (error) {
      /** A corrupt manifest is named, not replaced: replacing it would forget what may be removed. */
      return { manifest: NO_MANIFEST, problem: `the skills manifest could not be read (${error instanceof Error ? error.message : String(error)}), so nothing installed earlier is offered for removal` };
    }
  }

  /** Fetch one GitHub SKILL.md, with the host checked again on the response and the body capped as it arrives. */
  async #fetchSkill(url: string): Promise<{ readonly ok: true; readonly id: string; readonly text: string } | { readonly ok: false; readonly sentence: string }> {
    let response: Response;
    try {
      response = await this.#fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(SKILL_URL_TIMEOUT_MS) });
    } catch (error) {
      return { ok: false, sentence: `the URL could not be fetched: ${error instanceof Error ? error.message : String(error)}` };
    }
    if (!response.ok) return { ok: false, sentence: `the URL answered ${String(response.status)}, so no skill was read.` };
    if (response.url !== '') {
      const final = new URL(response.url);
      if (final.protocol !== 'https:') {
        return { ok: false, sentence: `the URL redirected to ${final.protocol} on ${final.host || 'an unreadable host'}; a skill is read over HTTPS only, so nothing was read.` };
      }
      if (hostOf(final.href) !== 'raw.githubusercontent.com' && hostOf(final.href) !== 'github.com') {
        return { ok: false, sentence: `the URL redirected to ${hostOf(final.href) ?? 'an unreadable host'}, which is not GitHub, so nothing was read.` };
      }
    }
    const length = Number(response.headers.get('content-length') ?? '0');
    if (Number.isFinite(length) && length > SKILL_URL_LIMIT) {
      return { ok: false, sentence: `the file is ${String(length)} bytes and the limit is ${String(SKILL_URL_LIMIT)}; a skill is a procedure, not a repository.` };
    }
    let text: string;
    try {
      text = await cappedText(response, SKILL_URL_LIMIT);
    } catch (error) {
      return { ok: false, sentence: error instanceof Error ? error.message : String(error) };
    }
    const id = idOf(url, text);
    if (!id.ok) return id;
    return { ok: true, id: id.id, text };
  }
}

/** The raw URL for a GitHub page or raw link, or the sentence that refuses it. */
export function rawGithubUrl(input: string): { readonly ok: true; readonly url: string } | { readonly ok: false; readonly sentence: string } {
  let parsed: URL;
  try {
    parsed = new URL(input.trim());
  } catch {
    return { ok: false, sentence: 'that is not a URL; paste the GitHub address of a SKILL.md file.' };
  }
  if (parsed.protocol !== 'https:') return { ok: false, sentence: 'only HTTPS URLs are read; a skill that arrives over plain HTTP is a skill anybody on the way could have changed.' };
  if (parsed.username !== '' || parsed.password !== '') return { ok: false, sentence: 'a URL with a user name or password in it is refused; the fetch would carry the secret.' };
  const host = parsed.hostname.toLowerCase();
  if (host === 'github.com') {
    const match = /^\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+)$/.exec(parsed.pathname);
    if (match === null) return { ok: false, sentence: 'that GitHub address is not a file; paste the page for the SKILL.md (the address with /blob/ in it) or its raw link.' };
    const [, owner, repo, ref, file] = match;
    if (!file!.toLowerCase().endsWith('skill.md')) return { ok: false, sentence: 'the address does not point at a SKILL.md, so there is no procedure to install.' };
    return { ok: true, url: `https://raw.githubusercontent.com/${owner!}/${repo!}/${ref!}/${file!}` };
  }
  if (host === 'raw.githubusercontent.com') {
    if (!parsed.pathname.toLowerCase().endsWith('skill.md')) return { ok: false, sentence: 'the address does not point at a SKILL.md, so there is no procedure to install.' };
    if (parsed.pathname.split('/').filter((one) => one !== '').length < 4) return { ok: false, sentence: 'that raw address does not name an owner, a repository, a branch and a file.' };
    return { ok: true, url: parsed.toString() };
  }
  return { ok: false, sentence: `${host} is not GitHub; a skill is installed from github.com or raw.githubusercontent.com.` };
}

/** The id a file declares, or the folder it sits in when it declares none. */
function idOf(url: string, text: string): { readonly ok: true; readonly id: string } | { readonly ok: false; readonly sentence: string } {
  const front = /^---\n([\s\S]*?)\n---/.exec(text.replace(/\r\n/g, '\n'));
  const declared = front === null ? '' : (/^name:\s*(.+)$/m.exec(front[1] ?? '')?.[1] ?? '').trim();
  const fromUrl = decodeURIComponent(new URL(url).pathname.split('/').filter((one) => one !== '').at(-2) ?? '').toLowerCase();
  const id = declared === '' ? fromUrl : declared;
  if (!isSkillId(id)) return { ok: false, sentence: `the file names \`${id}\`, which is not a skill id; use lowercase letters, digits and dashes.` };
  return { ok: true, id };
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** Read a body up to a cap, failing as soon as it crosses rather than after it is all in memory. */
export async function cappedText(response: Response, limit: number): Promise<string> {
  if (response.body === null) {
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > limit) throw new Error(`the file is larger than ${String(limit)} bytes; a skill is a procedure, not a repository.`);
    return text;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value === undefined) continue;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel().catch(() => undefined);
      throw new Error(`the file is larger than ${String(limit)} bytes; a skill is a procedure, not a repository.`);
    }
    chunks.push(value);
  }
  const joined = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    joined.set(chunk, at);
    at += chunk.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(joined);
}
