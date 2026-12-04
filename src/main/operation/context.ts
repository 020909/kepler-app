/**
 * What the agent knows besides the question (K31, M4): the project's own rules, the conversation so
 * far (compacted when it grows), and whether this turn is a plan.
 *
 *   rules    AGENTS.md at the project root and every .kepler/rules/*.md, in that order, capped, so a
 *            team can tell the agent how this lab works once instead of every turn.
 *   history  earlier turns of this conversation, newest kept whole; when they pass the budget the
 *            oldest are compacted to their question and the first lines of their answer, and the
 *            compacted block says it is compacted. Deterministic: no model call decides what to forget.
 *   plan     a plan turn may only read: tools that start jobs, write files, fetch data or spend quota
 *            are withheld, and the brief asks for numbered steps the person can approve.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { AgentTool } from './tools.ts';

export interface Turn {
  readonly prompt: string;
  readonly answer: string;
}

export type RunMode = 'agent' | 'plan';

/** The most rule text that reaches the brief; past it the rules are cut and say so. */
export const RULES_BUDGET = 8000;
/** The history budget in characters (about 6k tokens) before the oldest turns are compacted. */
export const HISTORY_BUDGET = 24_000;
/** Turns always kept whole, however long. */
export const KEEP_WHOLE = 2;

export async function readProjectRules(root: string | null): Promise<string | null> {
  if (root === null) return null;
  const parts: string[] = [];
  const agents = await readFile(path.join(root, 'AGENTS.md'), 'utf8').catch(() => null);
  if (agents !== null && agents.trim() !== '') parts.push(`### AGENTS.md\n\n${agents.trim()}`);
  const rulesDir = path.join(root, '.kepler', 'rules');
  const names = (await readdir(rulesDir).catch(() => [] as string[])).filter((name) => name.endsWith('.md')).sort();
  for (const name of names) {
    const text = await readFile(path.join(rulesDir, name), 'utf8').catch(() => '');
    if (text.trim() !== '') parts.push(`### .kepler/rules/${name}\n\n${text.trim()}`);
  }
  if (parts.length === 0) return null;
  const joined = parts.join('\n\n');
  return joined.length <= RULES_BUDGET ? joined : `${joined.slice(0, RULES_BUDGET)}\n\n(The rules continue past ${String(RULES_BUDGET)} characters and were cut here.)`;
}

/** Earlier turns as messages: whole while they fit, the oldest compacted into one block when not. */
export function historyMessages(history: readonly Turn[], budget = HISTORY_BUDGET): { role: 'user' | 'assistant'; content: string }[] {
  const size = (turn: Turn) => turn.prompt.length + turn.answer.length;
  let total = history.reduce((sum, turn) => sum + size(turn), 0);
  let cut = 0;
  while (total > budget && cut < history.length - KEEP_WHOLE) {
    total -= size(history[cut]!);
    cut += 1;
  }
  const messages: { role: 'user' | 'assistant'; content: string }[] = [];
  if (cut > 0) {
    const digest = history
      .slice(0, cut)
      .map((turn, index) => `${String(index + 1)}. Asked: ${turn.prompt.slice(0, 300)}\n   Answered: ${turn.answer.split('\n').filter((line) => line.trim() !== '').slice(0, 2).join(' ').slice(0, 400)}`)
      .join('\n');
    messages.push({ role: 'user', content: `Earlier in this conversation (compacted: ${String(cut)} turns shortened to their question and the start of the answer):\n${digest}` });
    messages.push({ role: 'assistant', content: 'Understood; I will treat those as context and not repeat them.' });
  }
  for (const turn of history.slice(cut)) {
    messages.push({ role: 'user', content: turn.prompt });
    messages.push({ role: 'assistant', content: turn.answer });
  }
  return messages;
}

/** Tools a plan turn may not call: they start jobs, write, fetch, spend quota or run commands. */
const ACTING = new Set([
  'propose_edit',
  'run_command',
  'run_experiment',
  'run_skill',
  'fetch_dataset',
  'test_model',
  'fine_tune_and_test',
  'rehearse_launch',
]);

/**
 * K31 (M5): the acting tools a person approves call by call unless they set approvals to automatic.
 * A proposal (propose_edit) and a command (run_command) are left out: each already waits for the
 * person in its own pane, and asking twice would be noise.
 */
export const NEEDS_APPROVAL: ReadonlySet<string> = new Set([...ACTING].filter((name) => name !== 'propose_edit' && name !== 'run_command'));

export function planTools(tools: readonly AgentTool[]): readonly AgentTool[] {
  return tools.filter((tool) => !ACTING.has(tool.spec.name));
}

/** The brief's extra sections for this turn. */
export function contextSections(options: { readonly rules: string | null; readonly mode: RunMode; readonly withheld: readonly string[] }): string {
  const sections: string[] = [];
  if (options.rules !== null) {
    sections.push(`## This project's rules\n\nThe people who work in this folder wrote these for you. Follow them unless they conflict with the five rules above, and say so when they do.\n\n${options.rules}`);
  }
  if (options.mode === 'plan') {
    sections.push(
      `## This turn is a plan\n\nDo not act. Read what you need, then answer with numbered steps the person can approve: for each, the tool you would call and with what, what it costs (GPU minutes, downloads), and what would make you stop. These tools are withheld this turn: ${options.withheld.join(', ')}.`,
    );
  }
  return sections.join('\n\n');
}
