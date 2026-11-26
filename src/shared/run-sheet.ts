/**
 * The run sheet: the four keys an episode carries, and what they make it share with another.
 *
 * A run is not identified by its config file. Two attempts can run the same config on a different
 * checkpoint, a different dataset revision, a different machine or a different serving mode, and a
 * record that names only the config claims those were the same experiment. The spec prints four
 * rows — `policy act@9f3c`, `set v3.1@b204`, `rig so101-a 71b9`, `serving rtc20` — and each row is
 * a key that opens every episode sharing it.
 *
 * **A key the record cannot prove is absent with its sentence, never invented.** The rig is read
 * from the attempt's own rig file, the policy and checkpoint from the command the run actually
 * ran, the set from the dataset the run named, and the serving mode from the takes' own controller
 * parameters. Wherever one of those is missing the row says which fact is missing, because a row
 * with a plausible default is a row that gets compared against a real one.
 */

export type IdentityKind = 'policy' | 'set' | 'rig' | 'serving' | 'protocol';

export const IDENTITY_KINDS: readonly IdentityKind[] = ['policy', 'set', 'rig', 'serving', 'protocol'];

export interface IdentityRow {
  readonly kind: IdentityKind;
  /** What the row is called on screen: `policy`, `set`, `rig`, `serving`. */
  readonly label: string;
  /** `act@9f3c`, or null when the record cannot prove it. */
  readonly value: string | null;
  /** Why there is no value, in the sentence a person reads; null when there is one. */
  readonly absence: string | null;
}

/** What one attempt contributes to a sheet. Every field is what the record says, or null. */
export interface RunFacts {
  readonly attemptId: string;
  /** From the command the run ran: `--policy`, `--checkpoint`. */
  readonly policy: string | null;
  readonly checkpoint: string | null;
  /** From the dataset the run named: `lerobot/pusht@v3.0`. */
  readonly set: string | null;
  /** The rig the attempt recorded, already reduced to a short fingerprint. */
  readonly rig: string | null;
  /** A digest of the controller parameters the takes were served with. */
  readonly serving: string | null;
  /**
   * A digest of the task card the run recorded against — the protocol that makes two runs
   * comparable at all. It is the one key that is a property of the folder the run ran in rather
   * than of the run itself, and the surface says so.
   */
  readonly protocol: string | null;
}

const LABELS: Record<IdentityKind, string> = {
  policy: 'policy',
  set: 'set',
  rig: 'rig',
  serving: 'serving',
  protocol: 'protocol',
};

/** `act@9f3c`: the policy and the weights it loaded. A policy with no digest is just the policy. */
function policyValue(policy: string | null, checkpoint: string | null): string | null {
  if (policy === null && checkpoint === null) return null;
  if (policy === null) return checkpoint === null ? null : short(checkpoint);
  return checkpoint === null ? policy : `${policy}@${short(checkpoint)}`;
}

/** A digest as the row prints it: the first four characters, which is how a person cites it. */
export function short(digest: string): string {
  const cleaned = digest.replace(/^sha256:/, '').replace(/[^A-Za-z0-9]/g, '');
  return cleaned.slice(0, 4) || digest.slice(0, 4);
}

/** The four rows, in the order the specification prints them. */
export function identityRows(facts: RunFacts): IdentityRow[] {
  const rows: IdentityRow[] = [];
  const policy = policyValue(facts.policy, facts.checkpoint);
  rows.push({
    kind: 'policy',
    label: LABELS.policy,
    value: policy,
    absence:
      policy === null
        ? 'its command names no --policy and no --checkpoint, so the record cannot say which weights ran'
        : null,
  });
  rows.push({
    kind: 'set',
    label: LABELS.set,
    value: facts.set,
    absence:
      facts.set === null
        ? 'its command names no --env, so the record cannot say which set these episodes came from'
        : null,
  });
  rows.push({
    kind: 'rig',
    label: LABELS.rig,
    value: facts.rig,
    absence:
      facts.rig === null
        ? 'no rig was recorded for this attempt, so the machine that produced these episodes is unknown'
        : null,
  });
  rows.push({
    kind: 'serving',
    label: LABELS.serving,
    value: facts.serving,
    absence:
      facts.serving === null
        ? 'its takes carry no controller parameters, so the record cannot say how it was served'
        : null,
  });
  rows.push({
    kind: 'protocol',
    label: LABELS.protocol,
    value: facts.protocol,
    absence:
      facts.protocol === null
        ? 'the folder this run ran in holds no tasks/ card, so the protocol it recorded against cannot be named'
        : null,
  });
  return rows;
}

/** The row as the specification prints it: `policy act@9f3c`, or the absence in its place. */
export function rowLine(row: IdentityRow): string {
  return row.value === null ? `${row.label} unknown` : `${row.label} ${row.value}`;
}

/** The value a key is compared by, or null when this attempt cannot prove it. */
export function valueOf(facts: RunFacts, kind: IdentityKind): string | null {
  switch (kind) {
    case 'policy':
      return policyValue(facts.policy, facts.checkpoint);
    case 'set':
      return facts.set;
    case 'rig':
      return facts.rig;
    case 'serving':
      return facts.serving;
    case 'protocol':
      return facts.protocol;
  }
}

/**
 * The attempts that share one key with this one.
 *
 * The comparison is on the key's own value and never on a substring of it: `act@9f3c` and
 * `act@9f3d` are two checkpoints, and a key that matched on the policy name alone would join two
 * experiments that differ in the thing the row exists to name.
 */
export function sharing(facts: readonly RunFacts[], kind: IdentityKind, mine: RunFacts): RunFacts[] {
  const value = valueOf(mine, kind);
  if (value === null) return [];
  return facts.filter((candidate) => candidate.attemptId !== mine.attemptId && valueOf(candidate, kind) === value);
}

/** `3 attempts · episodes 1, 2, 5`, or the sentence that says nobody else shares it. */
export function sharingLine(others: readonly RunFacts[], episodes: readonly number[]): string {
  if (others.length === 0) return 'no other attempt shares this key';
  const count = `${others.length} attempt${others.length === 1 ? '' : 's'}`;
  if (episodes.length === 0) return `${count} share it, and none of them recorded an episode`;
  return `${count} share it · episodes ${episodes.join(', ')}`;
}
