/**
 * Sending feedback: the preview first, the mail client second, and nothing in between.
 *
 * The bundle is the file; this module turns that exact text into a mail the person has already read.
 * It never sends anything itself — there is no transport here and no analytics endpoint to post to —
 * so the worst a mistake can do is open a draft. If the text is longer than a mail URL can carry,
 * the body says it was truncated and names the file the person attaches, rather than silently
 * sending half a report.
 */
export interface FeedbackSendOptions {
  /** Where feedback goes. An owner decision; null means this build has not been given one. */
  readonly address: string | null;
  /** A mail URL is not a file transfer; past this the body is cut and the file is the record. */
  readonly maxBodyChars?: number;
}

export interface FeedbackSend {
  readonly ok: boolean;
  /** Exactly the text of the bundle, unmodified. */
  readonly preview: string;
  /** What the mail client will be asked to open, or null when there is nowhere to send it. */
  readonly mailto: string | null;
  readonly sentence: string;
}

const DEFAULT_MAX = 1_800;

export function prepareFeedback(preview: string, options: FeedbackSendOptions): FeedbackSend {
  if (options.address === null || options.address.trim() === '') {
    return {
      ok: false,
      preview,
      mailto: null,
      sentence: `this build has no feedback address configured, so the report is shown and saved rather than sent: a person can attach it to any mail they choose`,
    };
  }
  const limit = options.maxBodyChars ?? DEFAULT_MAX;
  const cut = preview.length > limit;
  const body = cut ? `${preview.slice(0, limit)}\n[truncated at ${limit} characters: the full report is the file shown beside this mail]` : preview;
  const subject = preview.split('\n')[0] ?? 'Kepler feedback';
  const mailto = `mailto:${encodeURIComponent(options.address)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  return {
    ok: true,
    preview,
    mailto,
    sentence: cut
      ? `the first ${limit} characters are in the mail and the whole report is the file you can attach; nothing is sent until you press send in your own mail client`
      : 'the report is in your mail client as a draft; nothing is sent until you press send there',
  };
}

/** The address inside a prepared mail, so a surface can print where it is going before it goes. */
export function addressOf(mailto: string | null): string | null {
  if (mailto === null) return null;
  const match = /^mailto:([^?]*)/.exec(mailto);
  return match === null ? null : decodeURIComponent(match[1] ?? '');
}
