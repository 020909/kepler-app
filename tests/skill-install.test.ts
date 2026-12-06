// @vitest-environment node
/**
 * Installing a skill: packs, a GitHub URL, and the two promises that make Remove safe.
 *
 * The fetch is a stub in every URL test, so nothing here touches a network. What is asserted is the
 * rule rather than a server: HTTPS and GitHub only, the host checked again after a redirect, a body
 * capped while it is read, the manifest written beside the folders, and a hand-written skill that a
 * pack or a Remove must not touch.
 */
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SkillInstaller, SKILL_MANIFEST, rawGithubUrl } from '../src/main/skills/install.ts';
import { SkillLibrary } from '../src/main/skills/index.ts';
import { SKILL_PACKS, SKILL_URL_LIMIT, packById } from '../src/shared/skill-packs.ts';

const made: string[] = [];

async function folder(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), prefix));
  made.push(dir);
  return dir;
}

afterEach(async () => {
  for (const dir of made.splice(0)) await rm(dir, { recursive: true, force: true });
});

const SAMPLE = `---
name: github-pick
title: A skill from a URL
description: A procedure that arrived over the wire.
tools: read_file, run_command
---

1. Read the file with \`read_file\`.
2. Run the check with \`run_command\`.
`;

/** A fetch that answers one body and records what it was asked for. */
function fetchOnce(body: string, status = 200): { fetch: typeof fetch; calls: string[] } {
  const calls: string[] = [];
  const stub = (async (input: string | URL | Request) => {
    calls.push(String(input));
    return new Response(body, { status });
  }) as typeof fetch;
  return { fetch: stub, calls };
}

describe('packs', () => {
  it('installs every skill in a pack, writes the manifest, and the library sees them as the person’s own', async () => {
    const user = await folder('kepler-pack-user-');
    const installer = new SkillInstaller({ user });
    const pack = packById('lab-essentials');
    expect(pack).not.toBeNull();
    const result = await installer.installPack('lab-essentials');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.title).toContain('skills from Lab essentials');

    const listed = await new SkillLibrary({ user }).list(null);
    const ids = listed.skills
      .filter((one) => one.source === 'user')
      .map((one) => one.id)
      .sort();
    expect(ids).toEqual(pack!.skills.map((one) => one.id).sort());
    const manifest = JSON.parse(await readFile(path.join(user, SKILL_MANIFEST), 'utf8')) as { skills: { id: string; source: string; pack: string }[] };
    expect(manifest.skills.map((one) => [one.id, one.source, one.pack])).toEqual(pack!.skills.map((one) => [one.id, 'pack', 'lab-essentials']));
    const view = await installer.view();
    expect(view.installed).toHaveLength(pack!.skills.length);
    expect(view.problem).toBeNull();
  });

  it('refuses to overwrite a folder it did not install, and writes nothing of the pack', async () => {
    const user = await folder('kepler-pack-user-');
    const pack = packById('lab-essentials')!;
    const first = pack.skills[0]!;
    await mkdir(path.join(user, first.id), { recursive: true });
    await writeFile(path.join(user, first.id, 'SKILL.md'), 'my own procedure\n', 'utf8');

    const result = await new SkillInstaller({ user }).installPack('lab-essentials');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.sentence).toContain('was not installed by this application');
    expect(await readFile(path.join(user, first.id, 'SKILL.md'), 'utf8')).toBe('my own procedure\n');
    // The other skills in the pack were not written either: the preflight happens before any write.
    expect(await readdir(user)).toEqual([first.id]);
  });

  it('removes only what the manifest claims, and never a hand-written skill', async () => {
    const user = await folder('kepler-pack-user-');
    const installer = new SkillInstaller({ user });
    await installer.installPack('lab-essentials');
    const installed = packById('lab-essentials')!.skills[0]!;
    const removed = await installer.remove(installed.id);
    expect(removed.ok).toBe(true);
    expect(await readdir(user)).not.toContain(installed.id);

    await mkdir(path.join(user, 'written-by-hand'), { recursive: true });
    await writeFile(path.join(user, 'written-by-hand', 'SKILL.md'), SAMPLE.replace('github-pick', 'written-by-hand'), 'utf8');
    const refused = await installer.remove('written-by-hand');
    expect(refused.ok).toBe(false);
    if (refused.ok) return;
    expect(refused.sentence).toContain('was not installed by this application');
    expect(await readdir(path.join(user, 'written-by-hand'))).toEqual(['SKILL.md']);
    // A traversal is refused before it resolves to a path.
    expect((await installer.remove('../outside')).ok).toBe(false);
  });

  it('names a manifest it cannot read, and offers nothing for removal from it', async () => {
    const user = await folder('kepler-pack-user-');
    await mkdir(path.join(user, 'hand-written'), { recursive: true });
    await writeFile(path.join(user, 'hand-written', 'SKILL.md'), SAMPLE.replace('github-pick', 'hand-written'), 'utf8');
    await writeFile(path.join(user, SKILL_MANIFEST), '{ not json', 'utf8');
    const installer = new SkillInstaller({ user });
    const view = await installer.view();
    expect(view.problem).toContain('could not be read');
    expect(view.installed).toEqual([]);
    expect((await installer.remove('hand-written')).ok).toBe(false);
    // The corrupt file is named, not replaced: replacing it would forget what may be removed.
    expect(await readFile(path.join(user, SKILL_MANIFEST), 'utf8')).toBe('{ not json');
  });

  it('restores every skill it replaced when a reinstall fails partway through', async () => {
    const user = await folder('kepler-pack-user-');
    const installer = new SkillInstaller({ user });
    const pack = packById('lab-essentials');
    expect(pack).not.toBeNull();
    if (pack === null) return;
    expect((await installer.installPack('lab-essentials')).ok).toBe(true);

    const third = pack.skills[2]!;
    const thirdFolder = path.join(user, third.id);
    const before = await Promise.all(pack.skills.map((one) => readFile(path.join(user, one.id, 'SKILL.md'), 'utf8')));
    await chmod(thirdFolder, 0o555);
    try {
      await expect(installer.installPack('lab-essentials')).rejects.toThrow();
    } finally {
      await chmod(thirdFolder, 0o755);
    }

    /** The first two files were rewritten before the third failed; a rollback puts their old text back. */
    const after = await Promise.all(pack.skills.map((one) => readFile(path.join(user, one.id, 'SKILL.md'), 'utf8')));
    expect(after).toEqual(before);
    const manifest = JSON.parse(await readFile(path.join(user, SKILL_MANIFEST), 'utf8')) as { skills: { id: string }[] };
    expect(manifest.skills.map((one) => one.id).sort()).toEqual(pack.skills.map((one) => one.id).sort());
  });

  it('names every pack it offers and every skill in it', async () => {
    const view = await new SkillInstaller({ user: await folder('kepler-pack-user-') }).view();
    expect(view.packs.map((one) => one.id)).toEqual(SKILL_PACKS.map((one) => one.id));
    for (const pack of SKILL_PACKS) expect(pack.skills.length).toBeGreaterThan(0);
  });
});

describe('a SKILL.md from GitHub', () => {
  it('reviews without writing, then installs only after a confirmation', async () => {
    const user = await folder('kepler-url-user-');
    const { fetch, calls } = fetchOnce(SAMPLE);
    const installer = new SkillInstaller({ user, fetch });
    const url = 'https://github.com/lab/skills/blob/main/skills/github-pick/SKILL.md';

    const review = await installer.reviewUrl(url);
    expect(review.ok).toBe(true);
    if (!review.ok) return;
    expect(review.review.id).toBe('github-pick');
    expect(review.review.title).toBe('A skill from a URL');
    expect(review.review.steps).toHaveLength(2);
    expect(review.review.tools).toEqual(['read_file', 'run_command']);
    // Review is a read: nothing is on disk yet.
    expect(await readdir(user).catch(() => [] as string[])).toEqual([]);
    expect(calls[0]).toBe('https://raw.githubusercontent.com/lab/skills/main/skills/github-pick/SKILL.md');

    const unconfirmed = await installer.installUrl({ url, confirm: false });
    expect(unconfirmed.ok).toBe(false);
    if (unconfirmed.ok) return;
    expect(unconfirmed.sentence).toContain('needs the person to confirm');
    expect(await readdir(user).catch(() => [] as string[])).toEqual([]);

    const installed = await installer.installUrl({ url, confirm: true });
    expect(installed.ok).toBe(true);
    if (!installed.ok) return;
    expect(installed.id).toBe('github-pick');
    expect(await readFile(path.join(user, 'github-pick', 'SKILL.md'), 'utf8')).toBe(SAMPLE);
    /** The file is written from the preview, not fetched a second time: a URL that changed since
     * the person read it must not install a procedure they never saw. */
    expect(calls).toHaveLength(1);
    const view = await installer.view();
    expect(view.installed).toEqual([expect.objectContaining({ id: 'github-pick', source: 'url' })]);
  });

  it('refuses a redirect that leaves HTTPS, even when the host is still GitHub', async () => {
    const user = await folder('kepler-url-user-');
    const fetch = (async () => ({
      ok: true,
      status: 200,
      url: 'http://github.com/lab/skills/raw/main/SKILL.md',
      headers: new Headers(),
      text: async () => SAMPLE,
    })) as unknown as typeof fetch;
    const review = await new SkillInstaller({ user, fetch }).reviewUrl('https://github.com/lab/skills/blob/main/skills/github-pick/SKILL.md');
    expect(review.ok).toBe(false);
    if (review.ok) return;
    expect(review.sentence).toContain('HTTPS only');
    expect(await readdir(user).catch(() => [] as string[])).toEqual([]);
  });

  it('refuses to install a URL that was never reviewed', async () => {
    const user = await folder('kepler-url-user-');
    const { fetch, calls } = fetchOnce(SAMPLE);
    const installer = new SkillInstaller({ user, fetch });
    const answer = await installer.installUrl({ url: 'https://github.com/lab/skills/blob/main/skills/github-pick/SKILL.md', confirm: true });
    expect(answer.ok).toBe(false);
    if (answer.ok) return;
    expect(answer.sentence).toContain('review the URL first');
    expect(calls).toHaveLength(0);
    expect(await readdir(user).catch(() => [] as string[])).toEqual([]);
  });

  it('accepts a raw link and refuses every other host or scheme', () => {
    expect(rawGithubUrl('https://raw.githubusercontent.com/lab/skills/main/x/SKILL.md')).toEqual({
      ok: true,
      url: 'https://raw.githubusercontent.com/lab/skills/main/x/SKILL.md',
    });
    for (const url of [
      'http://github.com/lab/skills/blob/main/x/SKILL.md',
      'https://gitlab.com/lab/skills/blob/main/x/SKILL.md',
      'https://github.com/lab/skills/tree/main/x',
      'https://github.com/lab/skills/blob/main/x/README.md',
      'https://raw.githubusercontent.com/lab/skills/main/README.md',
      'not a url',
    ]) {
      const answer = rawGithubUrl(url);
      expect(answer.ok, url).toBe(false);
    }
  });

  it('refuses a body over the cap, and writes nothing', async () => {
    const user = await folder('kepler-url-user-');
    const { fetch } = fetchOnce('x'.repeat(SKILL_URL_LIMIT + 1));
    const installer = new SkillInstaller({ user, fetch });
    const review = await installer.reviewUrl('https://raw.githubusercontent.com/lab/skills/main/x/SKILL.md');
    expect(review.ok).toBe(false);
    if (review.ok) return;
    expect(review.sentence).toContain('larger than');
    expect(await readdir(user).catch(() => [] as string[])).toEqual([]);
  });

  it('refuses a file that will not parse, before the confirmation can install it', async () => {
    const user = await folder('kepler-url-user-');
    const { fetch } = fetchOnce('---\nname: Bad Name\ntitle: no\n---\n\n1. one step\n');
    const review = await new SkillInstaller({ user, fetch }).reviewUrl('https://raw.githubusercontent.com/lab/skills/main/x/SKILL.md');
    expect(review.ok).toBe(false);
    if (review.ok) return;
    expect(review.sentence).toContain('not a skill id');
  });

  it('accepts a declared name that is a valid id, and refuses a server error', async () => {
    const user = await folder('kepler-url-user-');
    const good = await new SkillInstaller({
      user,
      fetch: fetchOnce(SAMPLE.replace('name: github-pick', 'name: from-the-wire')).fetch,
    }).reviewUrl('https://raw.githubusercontent.com/lab/skills/main/x/SKILL.md');
    expect(good.ok).toBe(true);
    if (good.ok) expect(good.review.id).toBe('from-the-wire');

    const failed = await new SkillInstaller({ user, fetch: fetchOnce('nope', 404).fetch }).reviewUrl(
      'https://raw.githubusercontent.com/lab/skills/main/x/SKILL.md',
    );
    expect(failed.ok).toBe(false);
    if (failed.ok) return;
    expect(failed.sentence).toContain('404');
  });
});
