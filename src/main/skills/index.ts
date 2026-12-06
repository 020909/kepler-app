/**
 * The skill library: three roots, one precedence order, and a refusal per broken folder.
 *
 * Reading is deliberately total: a folder that is not a skill, a `SKILL.md` that will not parse and a
 * file that is not readable each become a refusal beside the list rather than a throw that hides the
 * skills that are fine. A person with one broken skill should still see the other eleven.
 *
 * The built-ins are compiled in, so the list works on a first launch with no folders at all; the two
 * folder roots are read when a call asks for them, because a project opens and closes while the
 * application runs.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  NO_SKILLS,
  parseSkill,
  skillAccepted,
  skillRefused,
  type SkillRefusal,
  type SkillResult,
  type SkillSource,
  type SkillView,
} from '../../shared/skills.ts';
import { BUILTIN_SKILLS } from './builtin.ts';

export interface SkillLibraryOptions {
  /** The person's own folder, `~/.kepler/skills` in production. */
  readonly user: string;
}

/** One skill that could not be read, named so a person can fix it. */
export interface SkillProblem {
  readonly folder: string;
  readonly sentence: string;
}

export interface SkillList {
  readonly skills: readonly SkillView[];
  /** What the list says when it is empty; empty itself when it is not. */
  readonly sentence: string;
  readonly problems: readonly SkillProblem[];
}

/** Where a project keeps its skills. Named once so the loader and the docs agree. */
export const PROJECT_SKILLS = path.join('.kepler', 'skills');

export class SkillLibrary {
  readonly #user: string;

  constructor(options: SkillLibraryOptions) {
    this.#user = options.user;
  }

  /** The folder installs are written to, so the installer cannot pick a different one. */
  get userRoot(): string {
    return this.#user;
  }

  /** The built-ins, parsed through the same parser a file goes through. */
  #builtinSkills(): { skills: SkillView[]; problems: SkillProblem[] } {
    const skills: SkillView[] = [];
    const problems: SkillProblem[] = [];
    for (const one of BUILTIN_SKILLS) {
      const parsed = parseSkill({ id: one.id, text: one.text, source: 'builtin', folder: 'built-in' });
      if (parsed.ok) skills.push(parsed.value);
      else problems.push({ folder: one.id, sentence: parsed.refusal.sentence });
    }
    return { skills, problems };
  }

  /** Every skill in one folder, with a problem per folder that could not be read. */
  async #fromFolder(root: string, source: SkillSource): Promise<{ skills: SkillView[]; problems: SkillProblem[] }> {
    const skills: SkillView[] = [];
    const problems: SkillProblem[] = [];
    let entries: { readonly name: string; isDirectory: () => boolean }[];
    try {
      entries = await readdir(root, { withFileTypes: true, encoding: 'utf8' });
    } catch {
      // No folder is the normal state of a person who has never written a skill.
      return { skills, problems };
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const folder = path.join(root, entry.name);
      let text: string;
      try {
        text = await readFile(path.join(folder, 'SKILL.md'), 'utf8');
      } catch {
        problems.push({ folder: entry.name, sentence: `\`${entry.name}\` has no SKILL.md, so there is nothing to run; a skill is a folder with that file in it.` });
        continue;
      }
      const parsed = parseSkill({ id: entry.name, text, source, folder });
      if (parsed.ok) skills.push(parsed.value);
      else problems.push({ folder: entry.name, sentence: parsed.refusal.sentence });
    }
    return { skills, problems };
  }

  /**
   * Every skill a project can see, nearest first.
   *
   * A later root never overwrites an earlier one: the project's copy of `audit-urdf` is the one that
   * runs, and the user's and the built-in are still listed under the same id only once. The dedupe is
   * by id, keeping the first, because two rows for one name would make the list lie about what runs.
   */
  async list(root: string | null): Promise<SkillList> {
    const builtin = this.#builtinSkills();
    const user = await this.#fromFolder(this.#user, 'user');
    const project = root === null ? { skills: [], problems: [] } : await this.#fromFolder(path.join(root, PROJECT_SKILLS), 'project');
    const seen = new Set<string>();
    const skills: SkillView[] = [];
    for (const one of [...project.skills, ...user.skills, ...builtin.skills]) {
      if (seen.has(one.id)) continue;
      seen.add(one.id);
      skills.push(one);
    }
    const problems = [...project.problems, ...user.problems, ...builtin.problems];
    return { skills, sentence: skills.length === 0 ? NO_SKILLS : '', problems };
  }

  /** One skill by id, from the root nearest to the project that has it. */
  async read(id: string, root: string | null): Promise<SkillResult<SkillView>> {
    const trimmed = id.trim();
    if (trimmed === '') return skillRefused('unknown-skill', 'no skill was named; the list in Settings names the ones that exist.');
    const listed = await this.list(root);
    const found = listed.skills.find((one) => one.id === trimmed);
    if (found !== undefined) return skillAccepted(found);
    const known = listed.skills.map((one) => one.id).join(', ');
    return skillRefused('unknown-skill', `there is no skill called \`${trimmed}\`; the skills here are: ${known === '' ? 'none' : known}.`);
  }

  /** The refusal shape a caller can print when a skill folder exists but will not parse. */
  static refusalOf(problem: SkillProblem): SkillRefusal {
    return { code: 'unreadable', sentence: problem.sentence };
  }
}
