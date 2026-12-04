/**
 * `@` mentions in Home's composer (K31, M4): a model test, the open dataset, an episode of it, or a
 * Hub model, picked from a menu and expanded into context the agent reads, so a question can point at
 * a thing instead of describing it.
 */
import type { SlashSkill } from './skill-slash';

export interface Mention extends SlashSkill {
  /** What the agent is told when the mention is used. */
  readonly context: string;
}

/** The text after a trailing `@` while it is being typed, or null. */
export function mentionQuery(sentence: string): string | null {
  const match = /(?:^|\s)@([\w./:-]*)$/.exec(sentence);
  return match === null ? null : (match[1] ?? '').toLowerCase();
}

export function matchMentions(mentions: readonly Mention[], query: string): readonly Mention[] {
  if (query === '') return mentions.slice(0, 8);
  const starts = mentions.filter((one) => one.id.toLowerCase().startsWith(query));
  const contains = mentions.filter((one) => !starts.includes(one) && (one.id.toLowerCase().includes(query) || one.title.toLowerCase().includes(query)));
  return [...starts, ...contains].slice(0, 8);
}

/** The sentence with its trailing `@query` replaced by the picked mention. */
export function insertMention(sentence: string, mention: Mention): string {
  return sentence.replace(/@[\w./:-]*$/, `@${mention.id} `);
}

/** The prompt with a context block for every mention it uses; unchanged when it uses none. */
export function expandMentions(prompt: string, mentions: readonly Mention[]): string {
  const used = mentions.filter((one) => new RegExp(`(^|\\s)@${one.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=\\s|$|[,.;:!?])`).test(prompt));
  if (used.length === 0) return prompt;
  return `${prompt}\n\nWhat the mentions point at:\n${used.map((one) => `- @${one.id}: ${one.context}`).join('\n')}`;
}

/** An `@episode:N` the person is typing, against the open dataset; null when it does not fit. */
export function episodeMention(query: string, dataset: { readonly root: string; readonly episodes: number } | null): Mention | null {
  const match = /^episode:(\d+)$/.exec(query);
  if (match === null || dataset === null) return null;
  const index = Number(match[1]);
  if (index >= dataset.episodes) return null;
  return {
    id: `episode:${String(index)}`,
    title: `Episode ${String(index)}`,
    description: `Episode ${String(index)} of the open dataset`,
    context: `episode ${String(index)} of the dataset at ${dataset.root}`,
  };
}
