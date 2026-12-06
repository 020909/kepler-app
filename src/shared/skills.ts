/**
 * Skills: a named procedure a person saved, and the agent can run.
 *
 * A skill is a folder holding `SKILL.md`, with a short frontmatter and a numbered list of steps.
 * The steps are instructions to the agent, not a script: each one names what to do and, in the
 * frontmatter's `tools`, which tools the procedure will use — so a skill that reaches for a tool this
 * build does not have is caught by a test rather than by a model at 2 a.m.
 *
 * Three places hold skills, and one id resolves to exactly one of them: the project's
 * `.kepler/skills` wins over the person's `~/.kepler/skills`, which wins over the twelve built-ins.
 * That order is the product's usual one — the nearer the folder, the louder the rule — and it means a
 * project can replace a built-in without editing the application.
 *
 * The sentences are placeholder copy. `CAPY-UI-REQUESTS.md` records each one with the fact it
 * states and asks the designer for the final wording; the tests hold the fact, never the phrasing.
 */

/** Where a skill was read from. The order in `resolve` is the precedence. */
export type SkillSource = 'project' | 'user' | 'builtin';

/** Where an installed skill came from, which is what the manifest remembers. */
export type SkillInstallSource = 'pack' | 'url';

/** One row of the manifest the application writes beside the folders it installed. */
export interface InstalledSkillView {
  readonly id: string;
  readonly title: string;
  readonly source: SkillInstallSource;
  readonly pack?: string;
  readonly url?: string;
  readonly installedAt: string;
}

/** A pack, as a list needs to show it: what is in it, not its file bodies. */
export interface SkillPackView {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly skills: readonly string[];
}

export interface SkillPacksView {
  readonly packs: readonly SkillPackView[];
  /** What this application installed, so Remove is offered only where it will work. */
  readonly installed: readonly InstalledSkillView[];
  /** A manifest that would not parse, named rather than silently replaced. */
  readonly problem: string | null;
}

/** The preview a URL is shown as before anything is written. */
export interface SkillUrlReview {
  readonly url: string;
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly steps: readonly string[];
  readonly tools: readonly string[];
  readonly sentence: string;
}

export type SkillInstallResult =
  | { readonly ok: true; readonly id: string; readonly title: string; readonly path: string }
  | { readonly ok: false; readonly sentence: string };

export interface SkillStep {
  /** 1 based, as the list prints it. */
  readonly index: number;
  readonly text: string;
}

export interface SkillView {
  /** The folder name, and the id every surface names it by. */
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly steps: readonly SkillStep[];
  /** The tools the procedure says it uses. Checked against the catalogue, never guessed. */
  readonly tools: readonly string[];
  readonly source: SkillSource;
  /** The folder it was read from, or `built-in` for one compiled in. */
  readonly folder: string;
}

export type SkillRefusalCode = 'no-file' | 'no-name' | 'no-steps' | 'bad-id' | 'duplicate' | 'unreadable' | 'unknown-skill';

export interface SkillRefusal {
  readonly code: SkillRefusalCode;
  readonly sentence: string;
}

export type SkillResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly refusal: SkillRefusal };

export function skillRefused(code: SkillRefusalCode, sentence: string): { readonly ok: false; readonly refusal: SkillRefusal } {
  return { ok: false, refusal: { code, sentence } };
}

export function skillAccepted<T>(value: T): { readonly ok: true; readonly value: T } {
  return { ok: true, value };
}

/** The one sentence an empty list prints. */
export const NO_SKILLS = 'no skills yet; a skill is a saved procedure the agent can run, one step at a time.';

const ID = /^[a-z0-9][a-z0-9-]*$/;

/** What a folder's name must look like. A skill whose folder is not an id is refused by name. */
export function isSkillId(id: string): boolean {
  return ID.test(id);
}

interface Front {
  readonly fields: Readonly<Record<string, string>>;
  readonly body: string;
}

/**
 * Split the frontmatter from the body.
 *
 * The frontmatter is the four keys a skill has, one per line, `key: value`. A file with no
 * frontmatter is not refused here — it is refused later for having no name or no steps, which is the
 * fact worth printing. Unknown keys are kept rather than rejected: a skill from a later version of
 * this application should still load, because a procedure is prose.
 */
export function splitFrontmatter(text: string): Front {
  const normalised = text.replace(/\r\n/g, '\n');
  if (!normalised.startsWith('---\n')) return { fields: {}, body: normalised };
  const end = normalised.indexOf('\n---', 4);
  if (end === -1) return { fields: {}, body: normalised };
  const head = normalised.slice(4, end);
  const body = normalised.slice(end + 4).replace(/^\n/, '');
  const fields: Record<string, string> = {};
  for (const line of head.split('\n')) {
    const match = /^([a-z][a-z0-9_-]*):\s*(.*)$/i.exec(line.trim());
    if (match !== null) fields[match[1]!.toLowerCase()] = match[2]!.trim();
  }
  return { fields, body };
}

/** The numbered steps of a body, in order; a line that is not one is prose and is not a step. */
export function stepsOf(body: string): SkillStep[] {
  const steps: SkillStep[] = [];
  for (const line of body.split('\n')) {
    const match = /^\s*(\d+)[.)]\s+(.+)$/.exec(line);
    if (match !== null) steps.push({ index: steps.length + 1, text: match[2]!.trim() });
  }
  return steps;
}

export interface ParseSkillInput {
  /** The folder name, which is the id. */
  readonly id: string;
  readonly text: string;
  readonly source: SkillSource;
  readonly folder: string;
}

/**
 * Read one `SKILL.md` into the view every surface prints.
 *
 * The id comes from the folder, not from the file: a file that calls itself one thing inside a folder
 * called another would make the settings list and the hot path disagree. The id in the file, when
 * present, must match, and the refusal says which two names disagreed.
 */
export function parseSkill(input: ParseSkillInput): SkillResult<SkillView> {
  if (!isSkillId(input.id)) {
    return skillRefused('bad-id', `\`${input.id}\` is not a skill id; a skill folder is lowercase letters, digits and dashes, for example audit-urdf.`);
  }
  const { fields, body } = splitFrontmatter(input.text);
  const declared = (fields['name'] ?? '').trim();
  if (declared !== '' && declared !== input.id) {
    return skillRefused('no-name', `the SKILL.md in \`${input.id}\` calls itself \`${declared}\`; a skill's name is its folder name, so one of the two has to change.`);
  }
  const steps = stepsOf(body);
  if (steps.length === 0) {
    return skillRefused('no-steps', `\`${input.id}\` has no steps; a skill is a numbered list, and one with none is a name with nothing behind it.`);
  }
  const title = (fields['title'] ?? '').trim() === '' ? input.id : fields['title']!.trim();
  const description = (fields['description'] ?? '').trim();
  const tools = (fields['tools'] ?? '')
    .split(',')
    .map((one) => one.trim())
    .filter((one) => one !== '');
  return skillAccepted({ id: input.id, title, description, steps, tools, source: input.source, folder: input.folder });
}

/** One line for a skill's row: its title, its step count and the tools it names. */
export function skillSentence(skill: SkillView): string {
  const steps = `${skill.steps.length} ${skill.steps.length === 1 ? 'step' : 'steps'}`;
  const tools = skill.tools.length === 0 ? 'no tools' : skill.tools.join(', ');
  return `${skill.title} · ${steps} · ${tools}`;
}
