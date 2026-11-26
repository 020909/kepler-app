/**
 * One place a refusal becomes a sentence a person reads.
 *
 * Everything the renderer refuses arrives through the bridge, and a rejected IPC
 * call does not arrive as the sentence that was thrown. It arrives wrapped:
 * `Error invoking remote method 'kepler:change:compose': ChangeRefusal: <sentence>`.
 * Printing that puts the plumbing in front of the judgement, on screens whose whole
 * purpose is to say why something did not land.
 *
 * So the unwrapping is here rather than beside each catch, and every station, store
 * and beat routes its refusal through it. A station cannot bypass it by using a
 * different channel: the wrapper is the channel's, the sentence is the product's, and
 * this is the only function that knows the difference.
 */

/**
 * The channel-and-class wrapper Electron and the main process put in front of a message.
 *
 * `PLAIN` is the last one: an `Error` thrown with no named class of its own arrives as
 * `...: Error: <sentence>`, so a book that refuses in plain words would print the word `Error`
 * in front of its own judgement. The wrapper is the channel's; the sentence is the product's.
 */
const TRANSPORT = /^Error invoking remote method '[^']*':\s*/;
const CLASS = /^[A-Za-z]*Refusal:\s*/;
const PLAIN = /^Error:\s*/;

function unwrap(text: string): string {
  return text.replace(TRANSPORT, '').replace(CLASS, '').replace(PLAIN, '');
}

export function refusalSentence(error: unknown): string {
  if (typeof error === 'string') return unwrap(error);
  if (error instanceof Error) return unwrap(error.message);
  return unwrap(String(error));
}
