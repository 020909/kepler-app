import type { JSX } from 'react';

/**
 * The one line a reloaded window owes a person: what took the renderer and where the report is.
 *
 * The sentence is built in the main process, where the crash directory and the death count live,
 * and this renders it unchanged. It carries `data-crash-notice` because it is the element a
 * recovery drill reads to prove the window came back with something on it rather than a dead frame.
 * It renders nothing at all when there is nothing to say, so an ordinary launch carries no banner.
 */
export function CrashNotice(props: { readonly sentence: string; readonly report: string | null }): JSX.Element | null {
  if (props.sentence.trim() === '') return null;
  return (
    <p className="settings-safe-mode" data-crash-notice data-report={props.report ?? undefined} role="status">
      {props.sentence}
    </p>
  );
}
