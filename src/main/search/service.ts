/**
 * The index as the main process answers with it: the corpus, the configs each attempt composed to,
 * the vocabulary its folder was judged by, and the three questions the drawer asks.
 *
 * The document is assembled here rather than in the store, because assembly is the part that has to
 * be honest: the change vector comes from composing both attempts through the same resolver the
 * launcher uses, and the defects come from the verdicts recorded against the folder the attempt ran
 * in. A store that invented either would rank by a guess.
 */
import type { CorpusRow } from '../../shared/corpus.ts';
import type { IndexAnswer, IndexDocument, IndexQuery, RigLine } from '../../shared/search.ts';
import { changesFor, documentOf, rankDocuments, rigTimeline } from '../../shared/search.ts';
import { composeConfig } from '../config/index.ts';
import type { SearchIndex } from './index.ts';

export interface IndexRequest extends IndexQuery {
  /** The lab folder to read alongside the book, when one is open. */
  readonly root?: string;
  /** A query is not a conversation: the index answers at most this many rows, best first. */
  readonly limit?: number;
}

export interface IndexSources {
  readonly index: SearchIndex;
  /** Every attempt the record holds, as the corpus reads it. */
  readonly rows: (root: string | undefined) => Promise<readonly CorpusRow[]>;
  /** The reasons a person judged the folder the attempt ran in, in the product's closed list. */
  readonly verdictsAt: (root: string) => readonly string[];
  /** Where each attempt ran, so a verdict can be attributed to the folder it is about. */
  readonly cwdOf: (row: CorpusRow) => string | null;
}

/** The config keys an attempt resolved to, by composing its own file through the real resolver. */
async function composedOf(rows: readonly CorpusRow[]): Promise<Map<string, ReadonlyMap<string, string>>> {
  const files = [...new Set(rows.map((row) => row.configFile).filter((file): file is string => file !== null))];
  const byFile = new Map<string, ReadonlyMap<string, string>>();
  await Promise.all(
    files.map(async (file) => {
      const composed = await composeConfig({ file }).catch(() => null);
      if (composed === null) return;
      byFile.set(
        file,
        new Map(composed.entries.map((entry) => [entry.path, entry.resolvedValue ?? ''])),
      );
    }),
  );
  const byRow = new Map<string, ReadonlyMap<string, string>>();
  for (const row of rows) {
    if (row.configFile === null) continue;
    const entries = byFile.get(row.configFile);
    if (entries !== undefined) byRow.set(`${row.source}:${row.id}`, entries);
  }
  return byRow;
}

/** The policy family a composed config names, or null when the config does not say. */
function policyOf(entries: ReadonlyMap<string, string> | undefined): string | null {
  if (entries === undefined) return null;
  for (const key of ['policy.type', 'policy', 'policy_type', 'algo']) {
    const value = entries.get(key);
    if (value !== undefined && value !== '') return value;
  }
  return null;
}

/**
 * One read of the record, indexed and ranked.
 *
 * A row whose folder was judged carries those reasons as its defect vocabulary, and the sentence the
 * drawer prints counts what was actually searched: a query over four attempts and a query over forty
 * are different answers even when both return nothing.
 */
export async function searchAttempts(
  sources: IndexSources,
  request: IndexRequest,
): Promise<IndexAnswer & { readonly rigs: readonly RigLine[]; readonly written: number }> {
  const rows = await sources.rows(request.root);
  const composed = await composedOf(rows);
  const family = new Map<string, string | null>();
  for (const row of rows) family.set(`${row.source}:${row.id}`, policyOf(composed.get(`${row.source}:${row.id}`)));
  const changes = changesFor(rows, composed, family);

  const documents: IndexDocument[] = rows.map((row) => {
    const cwd = sources.cwdOf(row);
    const defects = cwd === null ? [] : sources.verdictsAt(cwd);
    return documentOf(row, {
      defects,
      change: changes.get(`${row.source}:${row.id}`) ?? [],
      policy: policyOf(composed.get(`${row.source}:${row.id}`)),
    });
  });

  const sync = sources.index.sync(documents);
  const bm25 = request.text === undefined ? new Map<string, number>() : sources.index.match(request.text);
  const answer = rankDocuments(documents, request, { bm25 });
  const limit = request.limit ?? 50;
  return {
    ...answer,
    hits: answer.hits.slice(0, limit),
    rigs: rigTimeline(documents),
    written: sync.written,
  };
}
