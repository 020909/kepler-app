/**
 * The harness's own script.
 *
 * No model is configured in this build — that is another thread's work — so the pane would be a
 * catalogue with nothing behind it. Instead the application runs a fixed script through the same
 * loop, the same gate and the same record, and the run header says `scripted`: what a person sees is
 * the harness, working, on their own folder. When a real provider is wired in, nothing here changes
 * except which `AgentProvider` the registrar is handed.
 *
 * The script is deliberately shaped to exercise the three outcomes in one run: a read that is
 * permitted, a read whose answer is above the ceiling, and an answer with no call at all.
 */
import type { AgentCompletion } from '../../shared/operation.ts';

/** The calls name the folder the run was opened against, because a script cannot know it. */
export function harnessScript(root: string | null): readonly AgentCompletion[] {
  const folder = root ?? '';
  return [
    {
      text: 'Reading the take table of the folder that is open.',
      toolCalls: [{ id: 'c1', name: 'read_take_table', arguments: { root: folder, limit: 5 } }],
    },
    {
      text: 'Now the lab history, which carries paths and prose.',
      toolCalls: [{ id: 'c2', name: 'read_attempt_history', arguments: { root: folder } }],
    },
    {
      text:
        'Two reads: the take table came back, and the history did not cross the ceiling. ' +
        'That is everything this script asks for; a model would decide the next step from those two answers.',
      toolCalls: [],
    },
  ];
}
