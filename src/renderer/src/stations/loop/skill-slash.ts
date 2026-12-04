/**
 * Slash skills in Home's composer (K30, after Cursor's and Antigravity's `/` menus).
 *
 * Typing `/` at the start of the composer lists the saved skills; choosing one fills `/id `, and
 * sending it asks the agent to load that skill through its `run_skill` tool and follow the steps,
 * with whatever was typed after the id as the context. A `/word` that names no skill is sent as it
 * was typed, so a sentence that happens to start with a slash is never swallowed.
 */
export interface SlashSkill {
  readonly id: string;
  readonly title: string;
  readonly description: string;
}

/** The text after a leading slash while the person is still typing the id, or null. */
export function slashQuery(sentence: string): string | null {
  const match = /^\/([a-z0-9-]*)$/i.exec(sentence);
  return match === null ? null : (match[1] ?? '').toLowerCase();
}

/** The skills whose id or title starts with, then contains, the query. */
export function matchSkills(skills: readonly SlashSkill[], query: string): readonly SlashSkill[] {
  if (query === '') return skills;
  const starts = skills.filter((skill) => skill.id.startsWith(query) || skill.title.toLowerCase().startsWith(query));
  const contains = skills.filter((skill) => !starts.includes(skill) && (skill.id.includes(query) || skill.title.toLowerCase().includes(query)));
  return [...starts, ...contains];
}

/** The prompt the agent receives for `/id rest`, or null when the id names no skill. */
export function skillPrompt(sentence: string, skills: readonly SlashSkill[]): string | null {
  const match = /^\/([a-z0-9-]+)(?:\s+([\s\S]*))?$/i.exec(sentence.trim());
  if (match === null) return null;
  const id = (match[1] ?? '').toLowerCase();
  if (!skills.some((skill) => skill.id === id)) return null;
  const rest = (match[2] ?? '').trim();
  return `Run the skill "${id}": call run_skill with name "${id}" and follow its steps in order.${rest === '' ? '' : ` Context: ${rest}`}`;
}
