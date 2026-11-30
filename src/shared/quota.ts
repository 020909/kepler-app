/**
 * A free tier is a budget, and a budget the product does not know is a budget the product spends.
 *
 * Kaggle's ~30 GPU hours a week are not spent by a cell; they are spent by a **session that is open**.
 * A notebook left open overnight destroys the week, and a person watching a spinner has no way to see
 * it happening. So the number this module produces is not "sessions submitted" — it is hours, read
 * from the sessions the record already knows about, counted while they are still open, against the
 * week Kaggle actually resets.
 *
 * The arithmetic is here rather than in a surface for the usual reason: a refusal and the sentence
 * beside the button have to be the same sentence, or a person is told one number and stopped by
 * another.
 */

/** The backend whose week this module counts. One free tier, named rather than assumed. */
export const KAGGLE_BACKEND = 'kaggle';

/** Kaggle's published weekly GPU allowance, in hours. It is a floor, not a guarantee. */
export const KAGGLE_HOURS_PER_WEEK = 30;

/**
 * What one run costs when this machine has never finished a GPU run to measure.
 *
 * Three hours is the middle of the 2–4 hour range an ACT fine-tune takes, and it is declared here
 * rather than inferred from a knob so the sentence can say it is a default. A budget estimated from
 * a number nobody measured has to say so, or it reads like a measurement.
 */
export const DEFAULT_RUN_HOURS = 3;

const HOUR = 3_600_000;

/** A session this build knows about: when it opened, when it closed, and whether it took a card. */
export interface QuotaSession {
  /** Epoch milliseconds. */
  readonly startedAt: number;
  /** Epoch milliseconds, or null while the session is still open — which is when quota burns. */
  readonly endedAt: number | null;
  readonly gpu: boolean;
}

/**
 * The shape a record has to have to be counted, which an attempt record already is.
 *
 * It is structural rather than a named import so the book in the main process and the attempt list a
 * surface already reads go through **one** mapping. Two copies of "what counts as a session" is how
 * the number beside the button and the number in the refusal start to disagree.
 */
export interface QuotaRecord {
  readonly startedAt: number | null;
  readonly endedAt: string | null;
  readonly recordedAt: string;
  readonly gpu: boolean;
}

/** The GPU sessions among a set of records, with an unstarted record dated from when it was written. */
export function sessionsOf(records: readonly QuotaRecord[]): QuotaSession[] {
  const sessions: QuotaSession[] = [];
  for (const record of records) {
    if (!record.gpu) continue;
    /**
     * A row with no start **never held a card**. The record stamps a start on the first sighting that
     * says `running`, so a submission the service refused, or one that sat in a queue until the run
     * gave up on it, arrives here with nothing to measure — and counting it from the time it was
     * written turned a refused push into three seconds of GPU time, which then became the "median of
     * the runs this machine has finished" and made every estimate zero. A session that never opened
     * is not a session.
     */
    const started = record.startedAt;
    if (started === null || !Number.isFinite(started)) continue;
    const ended = record.endedAt === null ? null : Date.parse(record.endedAt);
    sessions.push({ startedAt: started, endedAt: ended !== null && Number.isFinite(ended) ? ended : null, gpu: true });
  }
  return sessions;
}

/** The week a quota resets on, as two instants. */
export interface QuotaWeek {
  readonly startsAt: string;
  readonly resetsAt: string;
}

export interface QuotaWindow {
  readonly backend: string;
  readonly hoursPerWeek: number;
  readonly spentHours: number;
  readonly remainingHours: number;
  /** When the allowance comes back, in ISO form. */
  readonly resetsAt: string;
  /** The estimate for one run, and whether it came from measured runs or from the default. */
  readonly hoursPerRun: number;
  readonly measuredHoursPerRun: boolean;
}

/**
 * Kaggle's week: it resets **Saturday 00:00 UTC**, so the current week started on the most recent
 * Saturday and the allowance comes back seven days later.
 */
export function kaggleWeek(now: Date): QuotaWeek {
  const day = now.getUTCDay();
  /** Sunday is 0 and Saturday is 6, so the days since the last Saturday are (day + 1) % 7. */
  const since = (day + 1) % 7;
  const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - since);
  return { startsAt: new Date(start).toISOString(), resetsAt: new Date(start + 7 * 24 * HOUR).toISOString() };
}

/**
 * The hours the sessions spent inside a window.
 *
 * A session that is still open is counted up to `now`, because that is exactly how the quota is
 * spent: the notebook sitting open is the thing that costs the week, not the cell that ran in it.
 * A session that started before the window is clipped to it, so last week's run does not eat this
 * week's allowance twice.
 */
export function hoursSpent(sessions: readonly QuotaSession[], from: number, now: number): number {
  let milliseconds = 0;
  for (const session of sessions) {
    if (!session.gpu) continue;
    const start = Math.max(session.startedAt, from);
    const end = Math.min(session.endedAt ?? now, now);
    if (end > start) milliseconds += end - start;
  }
  return milliseconds / HOUR;
}

/** The middle of the finished GPU sessions this build has, or null when it has none to measure. */
export function measuredHoursPerRun(sessions: readonly QuotaSession[]): number | null {
  const finished = sessions
    .filter((session) => session.gpu && session.endedAt !== null && session.endedAt > session.startedAt)
    .map((session) => ((session.endedAt as number) - session.startedAt) / HOUR)
    .sort((left, right) => left - right);
  if (finished.length === 0) return null;
  const middle = Math.floor(finished.length / 2);
  return finished.length % 2 === 0 ? (finished[middle - 1]! + finished[middle]!) / 2 : finished[middle]!;
}

/** The budget as it stands, from the sessions this build has recorded. */
export function quotaWindow(
  sessions: readonly QuotaSession[],
  now: Date,
  options: { readonly backend?: string; readonly hoursPerWeek?: number } = {},
): QuotaWindow {
  const week = kaggleWeek(now);
  const hoursPerWeek = options.hoursPerWeek ?? KAGGLE_HOURS_PER_WEEK;
  const spent = hoursSpent(sessions, Date.parse(week.startsAt), now.getTime());
  const measured = measuredHoursPerRun(sessions);
  return {
    backend: options.backend ?? KAGGLE_BACKEND,
    hoursPerWeek,
    spentHours: spent,
    remainingHours: Math.max(0, hoursPerWeek - spent),
    resetsAt: week.resetsAt,
    hoursPerRun: measured ?? DEFAULT_RUN_HOURS,
    measuredHoursPerRun: measured !== null,
  };
}

/** `4.2` — one decimal, from the number rather than from the machine's locale. */
export function formatHours(hours: number): string {
  return hours.toFixed(1);
}

const MONTHS: readonly string[] = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * When the week resets, from explicit UTC parts.
 *
 * Built from `getUTC*` and a fixed month list, never from `toLocaleString`: the same instant has to
 * read the same in New York and on a CI runner, and a date formatted from the ambient locale is how
 * that stopped being true in this build once already.
 */
export function resetPhrase(iso: string): string {
  const at = new Date(iso);
  const day = at.getUTCDate();
  const month = MONTHS[at.getUTCMonth()] ?? '?';
  const hours = String(at.getUTCHours()).padStart(2, '0');
  const minutes = String(at.getUTCMinutes()).padStart(2, '0');
  return `${at.getUTCDay() === 6 ? 'Sat' : 'the week'} ${day} ${month} ${at.getUTCFullYear()} ${hours}:${minutes} UTC`;
}

/** The budget in the words a surface shows before anything is submitted. */
export function quotaLine(window: QuotaWindow): string {
  const left = formatHours(window.remainingHours);
  const of = formatHours(window.hoursPerWeek);
  const reset = resetPhrase(window.resetsAt);
  if (window.remainingHours <= 0) {
    return `0 of ${of} h left this week on ${window.backend}: the allowance comes back ${reset}`;
  }
  return `${left} of ${of} h left this week on ${window.backend} \u00b7 resets ${reset}`;
}

/**
 * Why a run that needs this many hours cannot be started, or null when it can.
 *
 * The sentence is the product here: it names the hours the run would spend, the hours that are left,
 * and the instant the week comes back — because "quota exceeded" sends a person to a support page and
 * this sends them to the right decision, which is either narrowing the sweep or waiting for Saturday.
 */
export function quotaRefusal(window: QuotaWindow, hoursNeeded: number, what: string): string | null {
  if (hoursNeeded <= window.remainingHours) return null;
  const reset = resetPhrase(window.resetsAt);
  if (window.remainingHours <= 0) {
    return `${what} needs ${formatHours(hoursNeeded)} h of ${window.backend}'s ${formatHours(window.hoursPerWeek)} h week and none of it is left: the allowance comes back ${reset}. Nothing was submitted`;
  }
  return `${what} needs ${formatHours(hoursNeeded)} h of ${window.backend}'s ${formatHours(window.hoursPerWeek)} h week and ${formatHours(window.remainingHours)} h are left: the week resets ${reset}. Nothing was submitted`;
}

/** What a run's own estimate is, said out loud, because a default is not a measurement. */
export function estimateLine(window: QuotaWindow): string {
  return window.measuredHoursPerRun
    ? `${formatHours(window.hoursPerRun)} h a run, from the median of the GPU runs this machine has finished`
    : `${formatHours(window.hoursPerRun)} h a run, which is the declared default: this machine has no finished GPU run to measure`;
}
