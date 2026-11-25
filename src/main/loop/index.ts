/**
 * The loop: one fact changes, everything that reads it recomputes, and the whole pass is timed.
 *
 * There is no cache to invalidate and no callback to miss. A recompute reads the files the
 * fact changed — the pin, the exclusion ledger, the audit report — and derives every stale
 * value from them, so the second click is the same code path as the first and a value cannot
 * be stale by omission. What the table in `shared/loop.ts` buys is that a surface asks for the
 * whole affected set in one call rather than deciding for itself what to refresh.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describeExclusions } from '../../shared/exclusion.ts';
import { affectedBy } from '../../shared/loop.ts';
import type { DerivedId, FactId, LoopResult, LoopNode, RecomputeRequest, Recomputed } from '../../shared/loop.ts';
import type { AuditReport } from '../../shared/audit.ts';
import type { ReferenceView } from '../../shared/exclusion.ts';
import { readView } from '../exclusions/index.ts';
import { newestPin } from '../pinning/index.ts';

export const AUDIT_REPORT = path.join('.kepler', 'audit.json');

interface Inputs {
  readonly root: string;
  readonly setRoot: string | null;
}

interface Derived {
  readonly value: unknown;
  readonly sentence: string;
}

/** What every value reads, computed at most once per pass and handed to whatever reads it. */
type Computed = ReadonlyMap<DerivedId, Derived>;

const COMPUTE: Record<DerivedId, (inputs: Inputs, computed: Computed) => Promise<Derived>> = {
  'reference-view': async (inputs) => {
    if (inputs.setRoot === null) {
      return { value: null, sentence: 'no reference set is pinned, so there is no view to compute' };
    }
    const read = await readView({ datasetRoot: inputs.root, setRoot: inputs.setRoot });
    if (read === null) {
      return { value: null, sentence: `no set is pinned at ${inputs.setRoot}` };
    }
    const counted =
      read.view.excluded.length === 0
        ? `${read.view.pinnedCount} episodes, none excluded`
        : describeExclusions(read.view.excluded, read.view.pinnedCount);
    return { value: read.view, sentence: `${counted}` };
  },

  'claim-number': async (_inputs, computed) => {
    const view = computed.get('reference-view')?.value as ReferenceView | null | undefined;
    if (view === null || view === undefined) {
      return { value: null, sentence: 'no reference view, so a claim has no n to carry' };
    }
    const sentence =
      view.excluded.length === 0
        ? `${view.entries.length} of ${view.pinnedCount} episodes: nothing excluded`
        : describeExclusions(view.excluded, view.pinnedCount);
    return {
      value: { episodes: view.entries.length, pinned: view.pinnedCount, excluded: view.excluded.length, sentence },
      sentence,
    };
  },

  'audit-tally': async (inputs, computed) => {
    const report = await readFile(path.join(inputs.root, AUDIT_REPORT), 'utf8')
      .then((text) => JSON.parse(text) as AuditReport)
      .catch(() => null);
    if (report === null) {
      return { value: null, sentence: 'no scan has been written for this folder' };
    }
    const view = computed.get('reference-view')?.value as ReferenceView | null | undefined;
    const out = new Set((view?.excluded ?? []).map((entry) => entry.episode));
    const counted = report.flags.filter((flag) => flag.episode === null || !out.has(flag.episode));
    const dropped = report.flags.length - counted.length;
    return {
      value: {
        flags: counted.length,
        scanned: report.flags.length,
        dropped,
        episodes: report.episodes,
        complete: report.complete,
      },
      sentence:
        dropped === 0
          ? `${counted.length} flags across ${report.episodes} episodes, none on an excluded episode`
          : `${counted.length} flags across ${report.episodes} episodes, ${dropped} dropped with the excluded episodes`,
    };
  },
};

/**
 * Recompute everything a fact made stale, in dependency order, and measure it.
 *
 * `performance.now()` rather than `Date.now()` because the budget is a fraction of a second
 * and the clock's resolution has to be finer than the thing being measured.
 */
export async function recompute(request: RecomputeRequest): Promise<LoopResult> {
  const started = performance.now();
  const stale = affectedBy(request.changed as LoopNode);
  /**
   * The set a person is working over is the folder's newest pin, the same resolution the
   * exclusion action uses. A surface that names no set and a surface that names one get the
   * same answer, so the receipt after a write cannot describe a different set than the write.
   */
  const named = request.setRoot ?? (await newestPin(request.root))?.root ?? null;
  const inputs: Inputs = { root: request.root, setRoot: named };
  const computed = new Map<DerivedId, Derived>();
  const recomputed: Recomputed[] = [];

  for (const id of stale) {
    const valueStarted = performance.now();
    const derived = await COMPUTE[id](inputs, computed);
    computed.set(id, derived);
    recomputed.push({ id, ...derived, ms: performance.now() - valueStarted });
  }

  return {
    changed: request.changed,
    stale,
    recomputed,
    totalMs: performance.now() - started,
    setRoot: inputs.setRoot,
  };
}

/** The facts an action invalidates, paired with the values they make stale. */
export function dependentOn(facts: readonly FactId[]): DerivedId[] {
  const stale = new Set<DerivedId>();
  for (const fact of facts) for (const id of affectedBy(fact)) stale.add(id);
  return [...stale];
}
