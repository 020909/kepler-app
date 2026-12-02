/**
 * The agent dock's record, read two other ways.
 *
 * A run's transcript is one list of rows. The conversation is what `OperationPane` draws as prose and
 * calls in order; these two selections are the same rows read as the changes it asked to make and as
 * the calls behind them. They are here rather than in the component because they are pure, and a
 * person deciding whether the dock shows a diff properly should be able to check it without a DOM.
 */
import type { OperationCall } from '../../../shared/operation.ts';
import { callOf } from '../../../shared/operation.ts';
import type { TranscriptEntry } from '../../../shared/code.ts';

/** Every call in the run's record, in the order they happened. */
export function callsOf(entries: readonly TranscriptEntry[]): readonly OperationCall[] {
  return entries.map(callOf).filter((call): call is OperationCall => call !== null);
}

/** One proposed change, as the diff pane reads it. */
export interface ProposedChange {
  readonly id: string;
  readonly file: string;
  /** The unified diff, when the proposal carries one. */
  readonly patch: string | null;
  /** True when the proposal replaces the whole file rather than patching lines. */
  readonly wholeFile: boolean;
  readonly deleting: boolean;
  readonly call: OperationCall;
}

/**
 * The calls in this run that asked to change a file.
 *
 * A proposal is identified by what it carries rather than by the tool's name: a call with a `file`
 * and one of `patch`, `content` or `delete` is a proposal whatever it is called, so a renamed tool
 * does not silently empty this pane.
 */
export function proposedOf(entries: readonly TranscriptEntry[]): readonly ProposedChange[] {
  return callsOf(entries).flatMap((call) => {
    const file = call.args['file'];
    const patch = call.args['patch'];
    const content = call.args['content'];
    const deleting = call.args['delete'] === true;
    if (typeof file !== 'string') return [];
    if (typeof patch !== 'string' && typeof content !== 'string' && !deleting) return [];
    return [
      {
        id: call.id,
        file,
        patch: typeof patch === 'string' ? patch : null,
        wholeFile: typeof content === 'string',
        deleting,
        call,
      },
    ];
  });
}
