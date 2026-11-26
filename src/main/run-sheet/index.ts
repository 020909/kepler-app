/**
 * The run sheet as the book and the rig files read it.
 *
 * Every fact here is read from a record rather than composed from what looks likely: the policy
 * and checkpoint from the command the run actually ran, the set from `--env`, the rig from the
 * attempt's own rig file, and the serving mode from a digest of the controller parameters the
 * takes carry. An attempt whose record lacks one of them gets an absence with its sentence, and
 * the row says so rather than printing a default that would then be compared against a real one.
 *
 * The join is exact: two attempts share a key when the key's value is the same string, never when
 * one contains the other, because `act@9f3c` and `act@9f3d` are two checkpoints.
 */
import { createHash } from 'node:crypto';
import { readTaskCard } from '../rig/card.ts';
import type { AttemptRecord } from '../../shared/attempt.ts';
import type { RigRecord } from '../../shared/rig.ts';
/** The facts a take carries that the sheet needs: which episode, and how it was served. */
export interface ServedTake {
  readonly episode: number;
  readonly params?: Readonly<Record<string, number>>;
}
import {
  IDENTITY_KINDS,
  identityRows,
  rowLine,
  sharing,
  sharingLine,
  short,
  valueOf,
  type IdentityKind,
  type IdentityRow,
  type RunFacts,
} from '../../shared/run-sheet.ts';

export interface SheetSibling {
  readonly kind: IdentityKind;
  /** The attempts sharing this key, each with the episodes its takes folder names. */
  readonly others: readonly { readonly attemptId: string; readonly episodes: readonly number[] }[];
  /** The line a person reads under the row. */
  readonly line: string;
}

export interface RunSheet {
  readonly attemptId: string;
  readonly rows: readonly IdentityRow[];
  readonly siblings: readonly SheetSibling[];
  /** Every attempt the sheet could compare against, so a person can see the size of the book. */
  readonly compared: number;
}

/** `so101-a 71b9`: the device or the host, and a digest of the record it came from. */
export function rigFingerprint(rig: RigRecord | null): string | null {
  if (rig === null) return null;
  const digest = short(createHash('sha256').update(JSON.stringify(rig)).digest('hex'));
  const name = rigName(rig);
  return `${name} ${digest}`;
}

function rigName(rig: RigRecord): string {
  const record = rig as unknown as Record<string, unknown>;
  const device = record['device'];
  if (device !== null && typeof device === 'object') {
    const serials = (device as Record<string, unknown>)['serials'];
    if (serials !== null && typeof serials === 'object') {
      const first = Object.values(serials as Record<string, unknown>).find((value) => typeof value === 'string');
      if (typeof first === 'string' && first !== '') return first.toLowerCase();
    }
  }
  const hostname = typeof record['hostname'] === 'string' ? record['hostname'] : '';
  return hostname.split('.')[0]?.toLowerCase() || 'host unknown';
}

/**
 * The serving mode, as the takes themselves state it.
 *
 * Every take the runner wrote records the controller parameters it actually used, so an attempt's
 * serving mode is a digest of those parameters while one set served the whole run. A run that
 * served more than one set under one attempt id says so — `9f3c+1` — because a key that silently
 * picked either one would join takes that were not served the same way.
 */
export function servingDigest(takes: readonly ServedTake[]): string | null {
  const shapes = new Set<string>();
  for (const take of takes) {
    const params = take.params;
    if (params === undefined) continue;
    const keys = Object.keys(params).sort();
    if (keys.length === 0) continue;
    shapes.add(keys.map((key) => `${key}=${String(params[key])}`).join(','));
  }
  const sorted = [...shapes].sort();
  const first = sorted[0];
  if (first === undefined) return null;
  const digest = short(createHash('sha256').update(first).digest('hex'));
  return sorted.length === 1 ? digest : `${digest}+${sorted.length - 1}`;
}

/**
 * The protocol a run recorded against, as a digest of the card in the folder it ran in.
 *
 * The card is a file the campaign keeps beside its takes rather than a field on the attempt, so
 * this reads the folder the run named and says which fact is missing when there is no card there.
 * Two attempts in the same folder share it by construction; two folders differ when their cards
 * differ, which is the comparison this key can actually support.
 */
export async function protocolDigest(cwd: string): Promise<string | null> {
  if (cwd.trim() === '') return null;
  try {
    const card = await readTaskCard(cwd);
    return `card${short(createHash('sha256').update(card.text).digest('hex'))}`;
  } catch {
    return null;
  }
}

/** What one attempt contributes: the command's own words, the rig file, and the takes' params. */
export function factsOf(
  attempt: AttemptRecord,
  rig: RigRecord | null,
  takes: readonly ServedTake[],
  protocol: string | null = null,
): RunFacts {
  return {
    attemptId: attempt.id,
    policy: attempt.uses.policy,
    checkpoint: attempt.uses.checkpoint,
    set: attempt.uses.dataset,
    rig: rigFingerprint(rig),
    serving: servingDigest(takes),
    protocol,
  };
}

export interface SheetSources {
  /** Every attempt the book holds, newest first. */
  readonly attempts: readonly AttemptRecord[];
  readonly rigs: ReadonlyMap<string, RigRecord>;
  /** One attempt's takes, so the serving digest and the episode list come from the folder itself. */
  readonly takesFor: (attemptId: string) => Promise<readonly ServedTake[]>;
}

/** The sheet for one attempt, with every sibling its keys find. */
export async function readRunSheet(sources: SheetSources, attemptId: string): Promise<RunSheet> {
  const mine = sources.attempts.find((attempt) => attempt.id === attemptId);
  if (mine === undefined) throw new Error(`${attemptId} is not an attempt in this book`);

  const facts: RunFacts[] = [];
  for (const attempt of sources.attempts) {
    const takes = await sources.takesFor(attempt.id).catch(() => []);
    const protocol = await protocolDigest(attempt.plan.cwd);
    facts.push(factsOf(attempt, sources.rigs.get(attempt.id) ?? null, takes, protocol));
  }
  const here = facts.find((entry) => entry.attemptId === attemptId)!;
  const rows = identityRows(here);

  const siblings: SheetSibling[] = [];
  for (const kind of IDENTITY_KINDS) {
    const others = sharing(facts, kind, here);
    const withEpisodes: { attemptId: string; episodes: number[] }[] = [];
    for (const other of others) {
      const takes = await sources.takesFor(other.attemptId).catch(() => []);
      const episodes = [...new Set(takes.map((take) => take.episode))].sort((left, right) => left - right);
      withEpisodes.push({ attemptId: other.attemptId, episodes });
    }
    const all = [...new Set(withEpisodes.flatMap((entry) => entry.episodes))].sort((left, right) => left - right);
    siblings.push({ kind, others: withEpisodes, line: sharingLine(others, all) });
  }

  return { attemptId, rows, siblings, compared: facts.length };
}

/** The row and what it shares, as one line each: `policy act@9f3c · 2 attempts share it · episodes 1, 2`. */
export function sheetLines(sheet: RunSheet): string[] {
  return sheet.rows.map((row) => {
    const sibling = sheet.siblings.find((entry) => entry.kind === row.kind);
    return `${rowLine(row)}${sibling === undefined ? '' : ` · ${sibling.line}`}`;
  });
}

export { valueOf };
