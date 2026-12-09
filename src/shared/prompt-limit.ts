/**
 * The longest prompt Kepler takes from a composer (8 Dec 2026). A paste of a whole log or file would
 * otherwise travel into the transcript, the ledger and the model's context in one piece. The same cap
 * is checked in the composer, in the IPC handler and when a run starts, so no path skips it.
 */
export const PROMPT_MAX_CHARS = 32_000;
export const PROMPT_TOO_LONG = 'Keep prompts under 32,000 characters; attach large files by path instead.';

export function promptTooLong(text: string): boolean {
  return text.length > PROMPT_MAX_CHARS;
}
