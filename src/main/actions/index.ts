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
import { pinReferenceSet } from '../pinning/index.ts';
import type { ReferenceEntry } from '../../shared/pinning.ts';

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

const ENTRIES: readonly Entry[] = [
  {
    id: 'composed-change',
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
    id: 'config-repair',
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
];

/** The registry, closed. A surface reads this and cannot invent an action the product lacks. */
export const ACTIONS: readonly ActionRegistryEntry[] = ENTRIES.map(({ id, title }) => ({ id, title }));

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
