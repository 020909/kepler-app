/**
 * The tag gate: a release of a suite goes out only when every policy it names has a verified
 * claim measured over that suite's own initial states.
 *
 * The gate is deliberately small and deliberately refuses. It does not re-measure anything and
 * cannot be persuaded by a claim in the abstract: it reads the suite file, reads the registry, and
 * asks of each policy the suite names whether an entry exists, verifies now, and pins this
 * suite's reference set root. A policy that fails is named with the reason — no claim, a stale
 * claim, or a claim over a different set — because "the gate refused" is a sentence nobody can act
 * on and "policy X has no claim" is one they can.
 *
 * The verdict is written to the profile as well as returned, so the answer a person pressed for
 * and the answer a colleague reads later are the same document.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { readRegistry, registryDirectory } from '../registry/index.ts';
import { readSuite, suiteFileName } from '../suites/index.ts';
import { dayOf, ladderOf } from '../../shared/suite.ts';
import type { LadderView, ReleaseGate, ReleaseRefusal } from '../../shared/suite.ts';

export function releasesDirectory(userData: string): string {
  return path.join(userData, 'releases');
}

export function gatePath(userData: string, id: string, suiteVersion: string): string {
  return path.join(releasesDirectory(userData), suiteFileName(id, suiteVersion));
}

/** Bare hex on both sides: a root compared against a prefixed one is a difference that is not one. */
function bareHex(value: string): string {
  return value.replace(/^blake3-/, '');
}

function line(label: string, value: string): string {
  return `${label.padEnd(9)}${value}`;
}

export interface GateOptions {
  /** The profile the suite and the registry live in. */
  readonly userData: string;
  readonly id: string;
  readonly suiteVersion: string;
  /** Defaults to now; a test passes one so the verdict's date is not the machine's. */
  readonly at?: string;
}

/**
 * Runs the gate for one suite version and writes its verdict.
 *
 * A suite that is not on disk is a refusal to gate rather than a verdict, because a verdict about
 * a suite nobody can read would be a verdict about nothing.
 */
export async function gateRelease(options: GateOptions): Promise<ReleaseGate> {
  const view = await readSuite(options.userData, options.id, options.suiteVersion);
  if (view === null) {
    throw new Error(`there is no suite ${options.id}@${options.suiteVersion} in this profile, so there is nothing to gate`);
  }
  const { suite } = view;
  const root = suite.referenceSetRoot === null || suite.referenceSetRoot === '' ? null : suite.referenceSetRoot;
  /** The registry is read at the gate's own instant, so a stale mark it sets carries that date. */
  const registry = await readRegistry(registryDirectory(options.userData), {
    profile: options.userData,
    ...(options.at === undefined ? {} : { now: options.at }),
  });

  const refusals: ReleaseRefusal[] = [];
  let passing = 0;
  if (root !== null) {
    for (const policy of suite.policies) {
      const claims = registry.entries.filter((entry) => entry.policy === policy);
      if (claims.length === 0) {
        refusals.push({
          policy,
          reason: 'no-claim',
          sentence: `no claim in this registry names policy ${policy}, so there is nothing to verify it with`,
        });
        continue;
      }
      const overSet = claims.filter(
        (entry) => entry.status === 'verified' && bareHex(entry.referenceSetRoot) === bareHex(root),
      );
      if (overSet.length > 0) {
        passing += 1;
        continue;
      }
      const stale = claims.find((entry) => entry.status === 'stale');
      if (stale !== undefined) {
        refusals.push({
          policy,
          reason: 'stale-claim',
          sentence: `the claim for policy ${policy} (${stale.address}) is stale since ${dayOf(
            stale.stale?.since ?? null,
          )}: ${stale.stale?.reason ?? 'the reason was not recorded'}`,
        });
        continue;
      }
      const other = claims[0]!;
      refusals.push({
        policy,
        reason: 'different-set',
        sentence: `the claim for policy ${policy} was measured over ${other.referenceSetRoot} and this suite pins ${root}, so it is not a claim about this suite`,
      });
    }
  }

  const reasons = [
    ...(root === null && view.absence !== null ? [view.absence] : []),
    ...(root !== null && suite.policies.length === 0
      ? ['this release names no policy, so there is nothing it would measure over these initial states']
      : []),
    ...refusals.map((refusal) => refusal.sentence),
  ];
  const ok = reasons.length === 0;
  const gate: ReleaseGate = {
    version: 1,
    at: options.at ?? new Date().toISOString(),
    suite: { id: suite.id, suiteVersion: suite.suiteVersion, referenceSetRoot: root },
    ok,
    lines: [
      line('suite', `${suite.id}@${suite.suiteVersion}`),
      line('root', root === null ? 'this suite pins no reference set root' : `blake3-${bareHex(root)}`),
      line(
        'policies',
        root !== null && suite.policies.length === 0
          ? 'this release names no policy'
          : `${passing} of ${suite.policies.length} have a verified claim over this set`,
      ),
      line('release', ok ? 'may go out' : `refused: ${reasons.join('; ')}`),
    ],
    refusals,
  };

  const directory = releasesDirectory(options.userData);
  await mkdir(directory, { recursive: true });
  await writeFile(gatePath(options.userData, suite.id, suite.suiteVersion), `${JSON.stringify(gate, null, 2)}\n`);
  return gate;
}

export interface GateRead {
  readonly gate: ReleaseGate | null;
  /** Why the verdict file could not be read, when it is there and does not parse. */
  readonly absence: string | null;
}

/** The verdict this profile holds for a suite version, read back rather than remembered. */
export async function readGate(userData: string, id: string, suiteVersion: string): Promise<GateRead> {
  const file = gatePath(userData, id, suiteVersion);
  const text = await readFile(file, 'utf8').catch(() => null);
  if (text === null) return { gate: null, absence: null };
  try {
    const parsed = JSON.parse(text) as Partial<ReleaseGate>;
    if (parsed.version !== 1 || typeof parsed.ok !== 'boolean' || !Array.isArray(parsed.lines)) {
      return { gate: null, absence: `${file} is there and does not read as a gate verdict` };
    }
    return { gate: parsed as ReleaseGate, absence: null };
  } catch {
    return { gate: null, absence: `${file} is there and is not JSON` };
  }
}

/**
 * The suite page: the versioned suite, every claim over its set, and the verdict last written.
 *
 * The rungs come from the registry on this read, so a claim admitted a minute ago is on the ladder
 * and an entry that went stale says so rather than disappearing.
 */
export async function readLadder(options: {
  readonly userData: string;
  readonly id: string;
  readonly suiteVersion: string;
}): Promise<LadderView> {
  const view = await readSuite(options.userData, options.id, options.suiteVersion);
  if (view === null) {
    throw new Error(`there is no suite ${options.id}@${options.suiteVersion} in this profile, so there is no ladder to read`);
  }
  const verdict = await readGate(options.userData, options.id, options.suiteVersion);
  const root = view.suite.referenceSetRoot;
  const registry = await readRegistry(registryDirectory(options.userData), { profile: options.userData });
  const rungs = root === null || root === '' ? [] : ladderOf(registry.entries, root);
  return { ...view, rungs, gate: verdict.gate, gateAbsence: verdict.absence };
}
