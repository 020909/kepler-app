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

/** The channel-and-class wrapper Electron and the main process put in front of a message. */
const TRANSPORT = /^Error invoking remote method '[^']*':\s*/;
const CLASS = /^[A-Za-z]*Refusal:\s*/;

export function refusalSentence(error: unknown): string {
  if (typeof error === 'string') {
    return error.replace(TRANSPORT, '').replace(CLASS, '');
  }
  if (error instanceof Error) {
    return error.message.replace(TRANSPORT, '').replace(CLASS, '');
  }
  return String(error).replace(TRANSPORT, '').replace(CLASS, '');
}
