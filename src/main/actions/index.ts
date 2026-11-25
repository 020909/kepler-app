/**
 * The registry: four actions, one place, and every one of them provable by dry run.
 *
 * Each entry is a single function that takes `dryRun`. The same code runs either way; the only
 * difference is whether the write happens, and `wrote` is the record of what really landed. That
 * is what makes a preview honest — it is the action, not a description of it.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type {
  ActionPrecondition,
  ActionPreview,
  ActionReceipt,
  ActionResult,
  ActionRegistryEntry,
  WorkspaceActionId,
} from '../../shared/actions.ts';
import type { ComposedChangeRequest } from '../../shared/change.ts';
import type { Ledger } from '../ai/ledger.ts';
import { auditDataset } from '../audit/index.ts';
import { composeChange } from '../config/change.ts';
import { composeConfig } from '../config/index.ts';
import { newestPin, pinReferenceSet } from '../pinning/index.ts';
import { hashEpisode } from '../hashing/episode.ts';
import { readDatasetIndex } from '../lerobot/index.ts';
import { readExclusions, readView, recordExclusion } from '../exclusions/index.ts';
import { describeExclusions, exclusionConditions, isExclusionReason, viewOfSet } from '../../shared/exclusion.ts';
import type { ExclusionKind } from '../../shared/exclusion.ts';
import type { ReferenceEntry, ReferenceSet } from '../../shared/pinning.ts';

export interface ActionContext {
  /** The folder every action works over. */
  readonly root: string;
  /** Suppress writes: the preview path. */
  readonly dryRun: boolean;
  /** Actions that record anything use the application's ledger. */
  readonly ledger?: Ledger;
  /** Action-specific parameters, typed by the action that reads them. */
  readonly params?: Readonly<Record<string, unknown>>;
}

interface Entry extends ActionRegistryEntry {
  readonly preconditions: (context: ActionContext) => Promise<ActionPrecondition[]>;
  readonly run: (context: ActionContext) => Promise<ActionResult>;
}

const present = async (file: string): Promise<boolean> =>
  readFile(file).then(
    () => true,
    () => false,
  );

/**
 * What the exclusion is about, with the three things a caller may leave out filled from the
 * folder rather than from the caller's imagination: the newest pin is the set a person is
 * working over, and the reason is the judgement they already recorded, because excluding an
 * episode they never judged would be a decision with no author.
 */
async function exclusionTarget(context: ActionContext): Promise<{
  readonly pinned: ReferenceSet | null;
  readonly setRoot: string | null;
  readonly episode: number | null;
  readonly kind: ExclusionKind;
  readonly reason: string | null;
  readonly actor: string;
  readonly at: string | null;
}> {
  const params = context.params ?? {};
  const episode = typeof params['episode'] === 'number' ? params['episode'] : null;
  const named = typeof params['setRoot'] === 'string' ? params['setRoot'] : null;
  const newest = named === null ? await newestPin(context.root) : null;
  const setRoot = named ?? newest?.root ?? null;
  const read = setRoot === null ? null : await readView({ datasetRoot: context.root, setRoot });

  const judged =
    context.ledger === undefined || episode === null
      ? null
      : ((await context.ledger.verdictsFor(context.root)).find((state) => state.target.id === episode)?.current ?? null);

  return {
    pinned: read?.pinned ?? null,
    setRoot,
    episode,
    kind: (params['kind'] === 'restore' ? 'restore' : 'exclude') as ExclusionKind,
    reason: typeof params['reason'] === 'string' ? params['reason'] : (judged?.reason ?? null),
    actor: typeof params['actor'] === 'string' ? params['actor'] : (judged?.actor ?? 'operator'),
    at: typeof params['at'] === 'string' ? params['at'] : null,
  };
}

const ENTRIES: readonly Entry[] = [
  {
    id: 'composed-change',
    invalidates: [],
    writes: false,
    confirms: false,
    title: 'Compose a change',
    preconditions: async (context) => {
      const request = context.params?.['change'] as ComposedChangeRequest | undefined;
      return [
        {
          code: 'change-supplied',
          sentence: 'a change to compose: the file as it would be after the edit',
          met: request !== undefined && typeof request.after === 'string',
        },
      ];
    },
    run: async (context) => {
      const request = context.params?.['change'] as ComposedChangeRequest;
      const change = await composeChange(request);
      /** Nothing lands: the four bands are the value, and the change itself is the write. */
      return {
        summary: change.verdict.sentence,
        value: change,
        wrote: [],
      };
    },
  },
  {
    id: 'rescan-audit',
    invalidates: ['scan'],
    writes: true,
    confirms: true,
    title: 'Scan the dataset for flags',
    preconditions: async (context) => [
      {
        code: 'dataset-open',
        sentence: 'a LeRobot v3 folder is open',
        met: await present(path.join(context.root, 'meta', 'info.json')),
      },
    ],
    run: async (context) => {
      const report = await auditDataset({ root: context.root, ...budgetOf(context) });
      if (context.dryRun) {
        return { summary: `${report.flags.length} flags in ${report.episodes} episodes`, value: report, wrote: [] };
      }
      const directory = path.join(context.root, '.kepler');
      await mkdir(directory, { recursive: true });
      const file = path.join(directory, 'audit.json');
      await writeFile(file, `${JSON.stringify(report, null, 2)}\n`);
      return {
        summary: `${report.flags.length} flags in ${report.episodes} episodes, written to .kepler/audit.json`,
        value: report,
        wrote: [file],
      };
    },
  },
  {
    id: 'repin-reference',
    invalidates: ['pin'],
    writes: true,
    confirms: true,
    title: 'Re-pin the reference set',
    preconditions: async (context) => {
      const params = context.params ?? {};
      return [
        {
          code: 'dataset-open',
          sentence: 'a LeRobot v3 folder is open',
          met: await present(path.join(context.root, 'meta', 'info.json')),
        },
        {
          code: 'repo-and-revision',
          sentence: 'the dataset names its repo and revision, so a pin can say what it pinned',
          met: typeof params['datasetRepo'] === 'string' && typeof params['datasetRevision'] === 'string',
        },
      ];
    },
    run: async (context) => {
      const params = context.params ?? {};
      const entries = (params['entries'] ?? []) as ReferenceEntry[];
      const pinned = await pinReferenceSet({
        datasetRoot: context.root,
        datasetRepo: String(params['datasetRepo']),
        datasetRevision: String(params['datasetRevision']),
        entries,
        write: !context.dryRun,
      });
      if (context.dryRun) {
        return {
          summary: `${entries.length} entries would pin to ${pinned.set.root}${pinned.reused ? ' (already pinned)' : ''}`,
          value: pinned.set,
          wrote: [],
        };
      }
      return {
        summary: `${entries.length} entries pinned to ${pinned.set.root}${pinned.reused ? ' (already pinned)' : ''}`,
        value: pinned.set,
        wrote: pinned.reused ? [] : [pinned.path],
      };
    },
  },
  {
    id: 'pin-episodes',
    invalidates: ['pin'],
    writes: true,
    confirms: true,
    title: 'Pin the episodes you name',
    preconditions: async (context) => {
      const params = context.params ?? {};
      const named = params['episodes'];
      return [
        {
          code: 'dataset-open',
          sentence: 'a LeRobot v3 folder is open',
          met: await present(path.join(context.root, 'meta', 'info.json')),
        },
        {
          code: 'episodes-named',
          sentence: 'at least one episode is named, because a set is what a person chose to measure over',
          met:
            named === undefined ||
            (Array.isArray(named) && named.length > 0 && named.every((one) => typeof one === 'number')),
        },
      ];
    },
    /**
     * A second reference set, made on demand from the bytes on disk.
     *
     * A pin is the episodes a number was measured over, so this hashes each named episode's own
     * slice — the chunk and camera files it occupies plus its row range — rather than its index,
     * which is what makes two pins of one dataset comparable at all. The read is bounded because a
     * hash per episode is a read of the whole chunk behind it, and the summary says how many
     * episodes were left out rather than pinning a silent subset.
     */
    run: async (context) => {
      const params = context.params ?? {};
      const index = await readDatasetIndex(context.root);
      const named = Array.isArray(params['episodes'])
        ? (params['episodes'] as number[])
        : index.episodes.map((episode) => episode.index);
      const limit = typeof params['limit'] === 'number' ? params['limit'] : 50;
      const chosen = named.slice(0, Math.max(1, limit));
      const left = named.length - chosen.length;

      const byIndex = new Map(index.episodes.map((episode) => [episode.index, episode]));
      const entries: ReferenceEntry[] = [];
      const missing: number[] = [];
      const unreadable: { episode: number; file: string }[] = [];
      for (const wanted of chosen) {
        const episode = byIndex.get(wanted);
        if (episode === undefined) {
          missing.push(wanted);
          continue;
        }
        try {
          const hash = await hashEpisode(index, episode);
          entries.push({ episode: episode.index, hash: hash.root });
        } catch (error) {
          /**
           * A folder whose info declares camera files and no longer holds them cannot be pinned
           * exactly, and a pin over the rows alone would be a different identity wearing the same
           * one. So the whole pin is refused and the missing file is named: a set that covers half
           * of what it claims to is the failure this product exists to catch.
           */
          const message = error instanceof Error ? error.message : String(error);
          const named = /\/\S+/.exec(message.replace(/^Kepler could not read /, ''))?.[0] ?? message;
          unreadable.push({ episode: episode.index, file: named.split(': ')[0] ?? named });
        }
      }
      if (unreadable.length > 0) {
        const first = unreadable[0]!;
        throw new Error(
          `nothing pinned: ${unreadable.length} of ${chosen.length} ${
            chosen.length === 1 ? 'episode' : 'episodes'
          } could not be hashed because this folder is missing files its own info declares, starting with ${
            first.file
          } for episode ${first.episode}`,
        );
      }
      if (entries.length === 0) {
        throw new Error(
          `no episode this folder holds was named, so nothing pinned: it has ${index.episodes.length} episodes and the names given were ${
            missing.length === 0 ? 'none' : missing.join(', ')
          }`,
        );
      }

      /**
       * The dataset's own name and revision when the caller knows them, and what the folder can
       * say when it does not. `meta/info.json` carries the format's codebase version and never a
       * repository revision, so a folder that is not a checkout is pinned as `unversioned` rather
       * than borrowing a version string that would make two different sets look like one.
       */
      const datasetRepo =
        typeof params['datasetRepo'] === 'string' && params['datasetRepo'] !== ''
          ? params['datasetRepo']
          : path.basename(path.resolve(context.root));
      const datasetRevision =
        typeof params['datasetRevision'] === 'string' && params['datasetRevision'] !== ''
          ? params['datasetRevision']
          : 'unversioned';

      const pinned = await pinReferenceSet({
        datasetRoot: context.root,
        datasetRepo,
        datasetRevision,
        entries,
        write: !context.dryRun,
      });

      const counted = `${entries.length} ${entries.length === 1 ? 'episode' : 'episodes'}`;
      const out = [
        `${counted} hashed and ${context.dryRun ? 'would pin' : 'pinned'} to ${pinned.set.root}`,
        pinned.reused ? 'this exact set was already pinned' : null,
        left > 0 ? `${left} more ${left === 1 ? 'episode was' : 'episodes were'} not hashed, because a pin reads the whole chunk behind each episode` : null,
        missing.length > 0 ? `${missing.length} named ${missing.length === 1 ? 'episode is' : 'episodes are'} not in this folder` : null,
        datasetRevision === 'unversioned' ? 'the folder names no revision, so the pin says unversioned' : null,
      ].filter((part): part is string => part !== null);

      return {
        summary: out.join(' · '),
        value: pinned.set,
        wrote: pinned.reused || context.dryRun ? [] : [pinned.path],
      };
    },
  },
  {
    id: 'config-repair',
    invalidates: [],
    writes: false,
    confirms: false,
    title: 'Repair a config from a diagnostic',
    preconditions: async (context) => {
      const params = context.params ?? {};
      const known = await present(String(params['configFile'] ?? ''));
      return [
        {
          code: 'config-in-reach',
          sentence: 'the config the diagnostic is about is inside the open folder',
          met: known,
        },
        {
          code: 'ledger-available',
          sentence: 'the proposal can be recorded, so it cannot exist without a row',
          met: context.ledger !== undefined,
        },
      ];
    },
    run: async (context) => {
      /**
       * The repair's own computation is its preview: the proposal it would record, the checks it
       * ran, and whether the change closes the diagnostic. Nothing is applied to a config here,
       * because no verb in this build writes one.
       */
      const composed = await composeConfig({ file: String(context.params?.['configFile']) });
      const targets = composed.targets.filter((target) => target.line !== null).length;
      return {
        summary: `${targets} of ${composed.targets.length} targets resolve to a line, so a repair can be anchored`,
        value: composed,
        wrote: [],
      };
    },
  },
  {
    id: 'exclude-episode',
    invalidates: ['exclusion'],
    writes: true,
    confirms: true,
    title: 'Exclude an episode from the set',
    preconditions: async (context) => {
      const target = await exclusionTarget(context);
      const rows = await readExclusions(context.root);
      return exclusionConditions(target.pinned, rows, target);
    },
    run: async (context) => {
      const target = await exclusionTarget(context);
      if (!isExclusionReason(target.reason)) throw new Error(`${String(target.reason)} is not a reason this product has`);
      const rows = await readExclusions(context.root);
      const read = target.pinned === null ? null : { view: viewOfSet(target.pinned, rows) };
      const restored = read?.view.excluded.find((entry) => entry.episode === target.episode);
      const recorded = await recordExclusion({
        datasetRoot: context.root,
        setRoot: String(target.setRoot),
        episode: Number(target.episode),
        kind: target.kind,
        reason: target.reason,
        actor: target.actor,
        reverses: target.kind === 'restore' ? (restored?.row ?? null) : null,
        /** A caller stamps the intent so the preview shows the row the perform will write. */
        ...(target.at === null ? {} : { at: target.at }),
        write: !context.dryRun,
      });
      const view = recorded.view;
      return {
        summary: `${context.dryRun ? 'would' : 'did'}: episode ${target.episode} ${
          target.kind === 'exclude' ? 'out of' : 'back in'
        } the set — ${describeExclusions(view.excluded, view.pinnedCount) || `${view.entries.length} of ${view.pinnedCount} left`}`,
        value: view,
        wrote: context.dryRun ? [] : [recorded.path],
      };
    },
  },
];

/** The registry, closed. A surface reads this and cannot invent an action the product lacks. */
export const ACTIONS: readonly ActionRegistryEntry[] = ENTRIES.map(({ id, title, writes, confirms, invalidates }) => ({ id, title, writes, confirms, invalidates }));

function entryFor(id: WorkspaceActionId): Entry {
  const found = ENTRIES.find((entry) => entry.id === id);
  if (found === undefined) {
    throw new Error(`${id} is not an action this product has; the registry is closed`);
  }
  return found;
}

const budgetOf = (context: ActionContext): { episodes?: number; budgetMs?: number } => ({
  ...(typeof context.params?.['episodes'] === 'number' ? { episodes: context.params['episodes'] as number } : {}),
  ...(typeof context.params?.['budgetMs'] === 'number' ? { budgetMs: context.params['budgetMs'] as number } : {}),
});

/**
 * The dry run. It is the same function as `perform` with writes suppressed, so a preview cannot
 * describe an action the real call would not take.
 */
export async function preview(id: WorkspaceActionId, context: Omit<ActionContext, 'dryRun'>): Promise<ActionPreview> {
  const entry = entryFor(id);
  const preconditions = await entry.preconditions({ ...context, dryRun: true });
  const unmet = preconditions.find((condition) => !condition.met);
  if (unmet !== undefined) {
    return {
      id,
      title: entry.title,
      preconditions,
      runnable: false,
      result: null,
      refusal: { code: unmet.code, sentence: unmet.sentence },
    };
  }
  const result = await entry.run({ ...context, dryRun: true });
  return { id, title: entry.title, preconditions, runnable: true, result, refusal: null };
}

/** The real call, which reports what landed rather than what it meant to do. */
export async function perform(id: WorkspaceActionId, context: Omit<ActionContext, 'dryRun'>): Promise<ActionReceipt> {
  const entry = entryFor(id);
  const preconditions = await entry.preconditions({ ...context, dryRun: false });
  const unmet = preconditions.find((condition) => !condition.met);
  if (unmet !== undefined) {
    return { id, ok: false, wrote: [], summary: 'nothing ran', refusal: { code: unmet.code, sentence: unmet.sentence } };
  }
  const result = await entry.run({ ...context, dryRun: false });
  return { id, ok: true, wrote: result.wrote, summary: result.summary, refusal: null };
}
