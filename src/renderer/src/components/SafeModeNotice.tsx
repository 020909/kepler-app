import type { JSX } from 'react';

/**
 * The one line a safe-mode boot owes a person: which crash caused it and what is off.
 *
 * The sentence is built by `decideSafeMode` in the main process, where the fatal marker lives, and
 * this renders it unchanged. It renders nothing at all when the sentence is empty, so a normal launch
 * carries no banner and no reserved space.
 */
export function SafeModeNotice(props: { readonly sentence: string }): JSX.Element | null {
  if (props.sentence.trim() === '') return null;
  return (
    <p className="settings-safe-mode" data-safe-mode role="status">
      {props.sentence}
    </p>
  );
}
