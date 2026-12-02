/**
 * Writing a claim, or refusing to.
 *
 * Every pin is a way for a number to stop being about what the reader thinks it is
 * about, so a claim that cannot pin all seven writes no document and records itself
 * as incomplete in the ledger. The ledger always gets a row: an attempt that vanished
 * without a trace is how a lab ends up unable to say which numbers were never filed.
 */
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { hashBytes } from '../hashing/blake3.ts';
import { PIN_NAMES } from '../../shared/claim.ts';
import { describeExclusions } from '../../shared/exclusion.ts';
import type { Claim, ClaimInput, ClaimNumber, ClaimWrite, Pin, PinName } from '../../shared/claim.ts';

const REASONS: Record<PinName, string> = {
  policy: 'the policy configuration this number is about',
  checkpoint: 'the exact weights that were evaluated',
  'reference-set': 'the episodes the number was measured over, pinned and ordered',
  evidence: 'the evaluation file the number was read from',
  design: 'the design that produced the number: pairing, stopping, strata, preregistration',
  recompute: 'our own recomputation of the number over the pinned evidence',
  rig: 'the dataset and machine the measurement happened on',
};

/**
 * Canonical JSON: keys sorted at every depth, no whitespace. Two claims with the same
 * content hash equal, which is what makes the id an identity rather than a filename.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`);
  return `{${entries.join(',')}}`;
}

async function pinValue(name: PinName, input: ClaimInput): Promise<string | null> {
  switch (name) {
    case 'policy':
      return input.policyHash;
    case 'checkpoint':
      return input.checkpointHash;
    case 'reference-set':
      return input.referenceSetRoot;
    case 'evidence':
      return input.evidenceHash;
    case 'design':
      return input.design === null ? null : await digestOf(input.design);
    case 'recompute':
      return input.number === null
        ? null
        : await digestOf({
            reported: input.number.reported,
            recomputed: input.number.recomputed,
            method: input.number.method,
          });
    case 'rig':
      return input.rigDigest;
  }
}

/** A small object's digest, through the same function that hashes every other pin. */
async function digestOf(value: unknown): Promise<string> {
  return hashBytes(new TextEncoder().encode(canonicalJson(value)));
}

export async function writeClaim(input: ClaimInput): Promise<ClaimWrite> {
  const missing: PinName[] = [];
  const pins: Pin[] = [];
  for (const name of PIN_NAMES) {
    const value = await pinValue(name, input);
    if (value === null || value === '') missing.push(name);
    else pins.push({ name, value, why: REASONS[name] });
  }

  /**
   * The number has to be ours. A claim whose reported value disagrees with the
   * recomputation is not refused here, because a divergence is a fact worth
   * recording; it is marked, and the interface renders it amber.
   */
  const number = input.number;
  const agrees = number !== null && Math.abs(number.reported - number.recomputed) <= 1e-9;

  /**
   * The exclusions the set was carrying. A claim that does not say its n shrank is the lie
   * this product exists to catch, so they are part of the document and part of its id.
   */
  const exclusions = input.exclusions ?? [];
  const pinnedCount = input.referenceSetSize ?? null;
  const exclusionsSentence =
    exclusions.length === 0 ? null : describeExclusions(exclusions, pinnedCount ?? number?.trials ?? 0);

  /**
   * A number whose trials do not match what is left of the set is not a smaller result, it
   * is a wrong one, so it is refused here rather than rendered with a footnote.
   */
  const surviving = pinnedCount === null ? null : pinnedCount - exclusions.length;
  const trialsMismatch = number !== null && surviving !== null && number.trials !== surviving;

  const problems: string[] = [];
  if (missing.length > 0) {
    problems.push(
      `this claim is missing ${missing.length === 1 ? 'one pin' : `${missing.length} pins`}: ${missing
        .map((name) => `${name} (${REASONS[name]})`)
        .join('; ')}`,
    );
  }

  /**
   * A comparison that is not claim-eligible is refused here rather than written with a footnote.
   *
   * The fairness gate has already read the two arms; this is the one place a claim document could
   * still be produced from them, so the refusal belongs here. A claim over different suites, moved
   * seeds or a changed predicate is not a weaker number, it is a number about something else, and
   * filing it — even with the refusal printed beside it — is how an honest refusal becomes a quote.
   */
  const comparison = input.comparison ?? null;
  if (comparison !== null && !comparison.eligibility.eligible) {
    problems.push(
      `this comparison is not claim-eligible (${comparison.eligibility.refusals.join(', ') || 'the gate named no code'}), so its number is about a different experiment than the one it names`,
    );
  }

  /**
   * The vectors and the rate have to be the same run.
   *
   * A claim whose per-episode vector covers fewer scenes than its number claims trials is not
   * recomputable: the reader would rebuild a table that disagrees with the rate beside it and have
   * no way to say which half was the measurement.
   */
  if (comparison !== null && number !== null && comparison.episodes.length !== number.trials) {
    problems.push(
      `the comparison carries ${comparison.episodes.length} episode vectors and the number says ${number.trials} trials, so the vector does not cover the rate`,
    );
  }

  if (trialsMismatch) {
    problems.push(
      `the number says ${number.trials} trials and the pinned set holds ${surviving} episodes after ${
        exclusions.length === 1 ? '1 exclusion' : `${exclusions.length} exclusions`
      }`,
    );
  }

  const status: Claim['status'] = problems.length === 0 ? 'complete' : 'incomplete';
  const incompleteReason = problems.length === 0 ? null : problems.join('; ');

  /**
   * The id covers every field except itself, status and reason included, so verify
   * can recompute it from the document alone without knowing how it was built.
   */
  const content = {
    version: 1 as const,
    writtenAt: input.writtenAt ?? new Date().toISOString(),
    pins,
    missing,
    status,
    incompleteReason,
    number: number === null ? null : { ...number, agrees },
    design: input.design,
    referenceSetRoot: input.referenceSetRoot,
    exclusions,
    exclusionsSentence,
    assisted_by: input.assistedBy,
    proposals: input.proposals,
    comparison,
  };
  const claim: Claim = { ...content, id: await hashBytes(new TextEncoder().encode(canonicalJson(content))) };

  const directory = path.resolve(input.into);
  await mkdir(directory, { recursive: true });
  const ledger = path.join(directory, 'claims.jsonl');
  await appendFile(ledger, `${canonicalJson(claim)}\n`);

  if (claim.status === 'incomplete') {
    return { claim, path: null, ledger, refused: true };
  }

  const file = path.join(directory, `${claim.id.replace(/^blake3-/, '')}.json`);
  await writeFile(file, `${JSON.stringify(claim, null, 2)}\n`);
  return { claim, path: file, ledger, refused: false };
}

/**
 * The claims a folder's ledger holds, oldest first, or a refusal naming the line it could not read.
 *
 * The ledger is the record of every claim this folder ever had, complete or refused. So a line
 * that is not a claim is an error naming its number rather than a row quietly left out: a reader
 * that skips what it cannot parse reports a folder with a missing claim as a folder that never
 * had one, and the difference between those two sentences is the whole point of the ledger.
 *
 * A folder that has never had a claim written into it has no ledger, and that is an empty list.
 */
export async function readClaimLedger(into: string): Promise<readonly Claim[]> {
  const ledger = path.join(path.resolve(into), 'claims.jsonl');
  let text: string;
  try {
    text = await readFile(ledger, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  const claims: Claim[] = [];
  const lines = text.split('\n');
  for (const [index, line] of lines.entries()) {
    if (line.trim() === '') continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      throw new Error(`${ledger} line ${index + 1} is not JSON, so this folder's claims cannot be read until it is fixed`);
    }
    if (typeof parsed !== 'object' || parsed === null || typeof (parsed as Claim).id !== 'string') {
      throw new Error(`${ledger} line ${index + 1} is JSON but not a claim, so the ledger cannot be trusted`);
    }
    claims.push(parsed as Claim);
  }
  return claims;
}

export function describeNumber(number: ClaimNumber): string {
  const percent = (value: number) => `${(value * 100).toFixed(1)}%`;
  return `${percent(number.rate)} [${percent(number.low)}, ${percent(number.high)}] · ${number.method}`;
}
