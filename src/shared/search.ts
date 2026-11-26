/**
 * The index: attempts, verdicts and defects as objects, and the three questions people ask their
 * memory as queries over them.
 *
 * The corpus answers *what does this machine hold*. This answers the questions an engineer actually
 * asks: what have we tried for this symptom, who has run this policy on this rig, and what changed
 * between the attempt that worked and the one that did not. Three of those are not text questions, so
 * a ranking over words alone would answer the wrong one: a search for `skew` that returns the attempt
 * whose note says `skew` and not the one that ran on the same rig with one different knob has found a
 * string, not a memory.
 *
 * So the score is three signals, and every weight is stated where it is used:
 *
 * - **the defect vocabulary and the record's own words**, matched over an FTS5 index and weighted by
 *   how rare each term is in this corpus (a term in one attempt of forty is the one that identifies it);
 * - **the change**, a normalised vector of the config keys that distinguished an attempt from its
 *   parent, compared by cosine;
 * - **the rig**, because two attempts on one machine and two attempts on two machines are different
 *   kinds of evidence and the same number means different things on each.
 *
 * No embeddings and no model call, so nothing here can be confident about a word it has never seen.
 * A term the corpus does not hold yields the sentence the spec asks for — `nothing in 43 attempts
 * mentions skew on this rig` — rather than a nearest neighbour dressed as an answer.
 */
import type { CorpusRow, CorpusSource } from './corpus.ts';

/** One attempt, as the index holds it. Everything in here is read from a record, never inferred. */
export interface IndexDocument {
  /** `book:413` or `fossil:#12`: the corpus's own key, so a hit leads back to the row it came from. */
  readonly key: string;
  readonly id: string;
  readonly source: CorpusSource;
  readonly state: string;
  readonly dataset: string | null;
  readonly config: string | null;
  readonly checkpoint: string | null;
  /** The hostname the attempt ran on, or null when the record names no machine. */
  readonly rig: string | null;
  /** `policy act`, `policy diffusion`… the family a person names, read from the config's own text. */
  readonly policy: string | null;
  readonly at: string | null;
  /** What this attempt is about, in the product's closed vocabularies: verdict reasons and audit kinds. */
  readonly defects: readonly string[];
  /** The config keys that distinguished this attempt from its parent, as `key=value` pairs. */
  readonly change: readonly string[];
  /** The words the record carries: the note, the dataset, the config's name, the state. */
  readonly words: readonly string[];
}

/** A row and what the ranking saw in it, so a hit can say why it is one. */
export interface IndexHit {
  readonly key: string;
  readonly id: string;
  readonly source: CorpusSource;
  readonly state: string;
  readonly dataset: string | null;
  readonly config: string | null;
  readonly rig: string | null;
  readonly at: string | null;
  /** The change that distinguished this attempt from its parent, as the row prints it. */
  readonly change: readonly string[];
  /** The vocabulary this attempt is about, from the verdicts on the folder it ran in. */
  readonly defects: readonly string[];
  /** The score, and the three parts it was made of, each in [0, 1]. */
  readonly score: number;
  readonly textScore: number;
  readonly changeScore: number;
  readonly defectScore: number;
  readonly rigMatch: number;
  /** Short sentences a person reads under the row: why this is an answer. */
  readonly because: readonly string[];
}

export interface IndexQuery {
  /** The words to look for, matched against the defect vocabulary and everything the record says. */
  readonly text?: string;
  /** The attempt to find others like, by its index key. */
  readonly like?: string;
  /** Narrow to one machine, by hostname. Empty means every machine. */
  readonly rig?: string;
}

export interface IndexAnswer {
  /** The hits, best first. */
  readonly hits: readonly IndexHit[];
  /** How many attempts the index searched, before any filter. */
  readonly searched: number;
  /** The line above the list, or the sentence a query that matched nothing gets. */
  readonly sentence: string;
  /** `fts5 bm25 + change cosine + rig`, named in every answer, as every number in this build is. */
  readonly method: string;
}

export const INDEX_METHOD = 'fts5 over the defect vocabulary and the record words · cosine over the change vector · rig equality';

/**
 * The weights, named once.
 *
 * A text query is mostly words but never only words — the spec's rule is that ranking is by similarity
 * of change, rig and defect vocabulary *and* the words — so the other three still move a row. A query
 * for similar attempts is not a text query at all: it is the change, the machine and the vocabulary,
 * which is why its words carry no weight.
 */
export const WEIGHTS = {
  text: { text: 0.55, change: 0.15, rig: 0.15, defects: 0.15 },
  like: { text: 0, change: 0.45, rig: 0.25, defects: 0.3 },
} as const;

/**
 * The words a query and a document are compared over.
 *
 * Splitting on anything that is not a letter or a digit is the whole of the tokeniser, deliberately:
 * `state-duplicated`, `state_duplicated` and `state duplicated` are one term in every record this
 * build writes, and a tokeniser that kept them apart would fail to answer the question with three
 * spellings in one corpus.
 */
export function tokenise(text: string): readonly string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 0);
}

/** Every word the document carries, defects included, deduplicated in the order they were read. */
export function wordsOf(document: IndexDocument): readonly string[] {
  const all = [
    ...document.words,
    ...document.change.flatMap((entry) => entry.split('=')),
    ...document.defects.flatMap((defect) => defect.split('-')),
    document.defects.join(' '),
    document.state,
    document.dataset ?? '',
    document.config ?? '',
    document.policy ?? '',
    document.rig ?? '',
  ];
  const seen = new Set<string>();
  for (const token of all.flatMap(tokenise)) seen.add(token);
  return [...seen];
}

/** How rare each term is in this corpus: `log(1 + N / df)`, so a term nobody else has identifies. */
export function documentFrequencies(documents: readonly IndexDocument[]): Map<string, number> {
  const df = new Map<string, number>();
  for (const document of documents) {
    for (const word of new Set(wordsOf(document))) df.set(word, (df.get(word) ?? 0) + 1);
  }
  const total = documents.length;
  const idf = new Map<string, number>();
  for (const [word, count] of df) idf.set(word, Math.log(1 + total / count));
  return idf;
}

/** A sparse vector keyed by term, so a change vector and a word vector are the same type. */
export type Vector = ReadonlyMap<string, number>;

function weighted(tokens: readonly string[], idf: Map<string, number>, fallback = 1): Vector {
  const counts = new Map<string, number>();
  for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1);
  const vector = new Map<string, number>();
  for (const [token, count] of counts) vector.set(token, count * (idf.get(token) ?? fallback));
  return vector;
}

/** Cosine similarity, and zero for two vectors with nothing in common rather than a NaN. */
export function cosine(left: Vector, right: Vector): number {
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (const [key, value] of left) {
    leftNorm += value * value;
    const other = right.get(key);
    if (other !== undefined) dot += value * other;
  }
  for (const value of right.values()) rightNorm += value * value;
  if (leftNorm === 0 || rightNorm === 0) return 0;
  return dot / Math.sqrt(leftNorm * rightNorm);
}

/** The terms two documents share, by weight, so a `because` line names the ones that mattered. */
function sharedTerms(left: Vector, right: Vector, limit: number): readonly string[] {
  const common: { term: string; weight: number }[] = [];
  for (const [term, value] of right) {
    const other = left.get(term);
    if (other !== undefined) common.push({ term, weight: value * other });
  }
  return common
    .sort((a, b) => b.weight - a.weight)
    .slice(0, limit)
    .map((entry) => entry.term);
}

/**
 * A document's change as a vector over the keys it moved, not over their values.
 *
 * Two attempts that moved `seed` from 1 to 2 and from 2 to 5 are the same kind of attempt, and a
 * vector keyed by `seed=1` would call them unrelated. What an engineer compares is which knob moved;
 * the value is what the row prints, not what the similarity is measured on.
 */
export function changeVector(document: IndexDocument, idf: Map<string, number>): Vector {
  return weighted(
    document.change.map((entry) => entry.split('=')[0] ?? entry),
    idf,
    1,
  );
}

/** A document's defect vocabulary as a vector, so two attempts judged the same way are near. */
export function defectVector(document: IndexDocument, idf: Map<string, number>): Vector {
  return weighted(document.defects, idf, 1);
}

/**
 * The ranking.
 *
 * `like` names a document rather than words, and the weights are chosen so that a query for similar
 * attempts is not answered by shared prose: an attempt whose note reads the same and whose config is
 * identical scores like its text, and an attempt on the same rig with the same change scores above
 * every attempt that merely says the same thing.
 */
export function rankDocuments(
  documents: readonly IndexDocument[],
  query: IndexQuery,
  signals: { readonly bm25?: ReadonlyMap<string, number> } = {},
): IndexAnswer {
  const idf = documentFrequencies(documents);
  const terms = tokenise(query.text ?? '');
  const rig = (query.rig ?? '').trim();
  const filtered = rig === '' ? documents : documents.filter((document) => document.rig === rig);
  const target = query.like === undefined ? null : documents.find((document) => document.key === query.like) ?? null;

  const weights = target === null ? WEIGHTS.text : WEIGHTS.like;
  const queryVector = weighted(terms, idf);
  const targetVector = target === null ? new Map<string, number>() : changeVector(target, idf);

  const targetDefects = target === null ? new Map<string, number>() : defectVector(target, idf);
  const maxima = { text: 1, change: 1, defects: 1 };
  const scored = filtered
    .filter((document) => document.key !== target?.key)
    .map((document) => {
      const words = weighted(wordsOf(document), idf);
      /**
       * The text signal is FTS5's own `bm25` where the caller has an index, because that is what the
       * index is for: it knows which attempts contain a term and how rare it is among them. A caller
       * without one gets the same term arithmetic computed here, so the ranking has one shape.
       */
      const text = signals.bm25 === undefined ? cosine(queryVector, words) : signals.bm25.get(document.key) ?? 0;
      const change = target === null ? 0 : cosine(targetVector, changeVector(document, idf));
      const defects = target === null ? 0 : cosine(targetDefects, defectVector(document, idf));
      const rigMatch = target === null ? (rig === '' ? 0 : 1) : document.rig !== null && document.rig === target.rig ? 1 : 0;
      return { document, words, text, change, defects, rigMatch };
    });
  for (const entry of scored) {
    maxima.text = Math.max(maxima.text, entry.text);
    maxima.change = Math.max(maxima.change, entry.change);
    maxima.defects = Math.max(maxima.defects, entry.defects);
  }

  const hits: IndexHit[] = scored
    .map((entry) => {
      const text = entry.text / maxima.text;
      const change = entry.change / maxima.change;
      const defects = entry.defects / maxima.defects;
      const score = weights.text * text + weights.change * change + weights.rig * entry.rigMatch + weights.defects * defects;
      const because: string[] = [];
      if (target !== null) {
        const keys = sharedTerms(targetVector, changeVector(entry.document, idf), 3);
        if (keys.length > 0) because.push(`shares ${keys.join(', ')} with ${target.id}`);
      }
      if (target !== null) {
        const vocabulary = sharedTerms(targetDefects, defectVector(entry.document, idf), 2);
        if (vocabulary.length > 0) because.push(`judged ${vocabulary.join(', ')} as ${target.id} was`);
      }
      const matched = terms.length === 0 ? [] : sharedTerms(queryVector, entry.words, 3);
      if (matched.length > 0) because.push(`mentions ${matched.join(', ')}`);
      if (entry.rigMatch === 1) because.push(target === null ? `ran on ${entry.document.rig}` : 'the same rig');
      if (because.length === 0) because.push('matched on the record alone');
      return {
        key: entry.document.key,
        id: entry.document.id,
        source: entry.document.source,
        state: entry.document.state,
        dataset: entry.document.dataset,
        config: entry.document.config,
        rig: entry.document.rig,
        at: entry.document.at,
        change: entry.document.change,
        defects: entry.document.defects,
        score,
        textScore: text,
        changeScore: change,
        defectScore: defects,
        rigMatch: entry.rigMatch,
        because,
      };
    })
    .filter((hit) => (target === null && terms.length === 0 ? false : hit.score > 0))
    .sort((left, right) => (right.score === left.score ? left.id.localeCompare(right.id) : right.score - left.score));

  return {
    hits,
    searched: documents.length,
    sentence: sentenceFor(documents, filtered, hits, query),
    method: INDEX_METHOD,
  };
}

/**
 * The line above the list, and the one the spec names for a query that found nothing.
 *
 * A count in the sentence is what makes it worth reading: `nothing in 43 attempts mentions skew on
 * this rig` tells a person whether the corpus is small or the question is wrong. `no results` says
 * neither, and a corpus that answered every question with a ranked list would teach a person to stop
 * believing the ranking.
 */
export function sentenceFor(
  documents: readonly IndexDocument[],
  filtered: readonly IndexDocument[],
  hits: readonly IndexHit[],
  query: IndexQuery,
): string {
  const asked = (query.text ?? '').trim();
  const rig = (query.rig ?? '').trim();
  const on = rig === '' ? '' : ` on this rig`;
  if (query.like !== undefined) {
    const target = documents.find((document) => document.key === query.like) ?? null;
    return target === null
      ? `nothing in ${documents.length} ${plural(documents.length)} carries the attempt ${query.like}`
      : `${hits.length} of ${documents.length} ${plural(documents.length)} are like ${target.id}`;
  }
  if (asked === '') {
    return `${documents.length} ${plural(documents.length)} indexed`;
  }
  if (hits.length === 0) {
    return `nothing in ${filtered.length} ${plural(filtered.length)} mentions ${JSON.stringify(asked)}${on}`;
  }
  return `${hits.length} of ${filtered.length} ${plural(filtered.length)} mention ${JSON.stringify(asked)}${on}`;
}

const plural = (count: number): string => (count === 1 ? 'attempt' : 'attempts');

/** A corpus row as the index sees it, before the main process adds the change and the defects. */
export function documentOf(row: CorpusRow, extras: { defects?: readonly string[]; change?: readonly string[]; policy?: string | null } = {}): IndexDocument {
  const words = [row.id, row.state, row.note ?? '', row.takes === null ? '' : `${row.takes} takes`];
  return {
    key: `${row.source}:${row.id}`,
    id: row.id,
    source: row.source,
    state: row.state,
    dataset: row.dataset,
    config: row.config,
    checkpoint: row.checkpoint,
    rig: row.rig?.hostname ?? null,
    policy: extras.policy ?? null,
    at: row.recordedAt,
    defects: extras.defects ?? [],
    change: extras.change ?? [],
    words,
  };
}

/**
 * The rig timeline: policy families by machine, with the newest attempt each carried.
 *
 * A person asks "who has run this policy on this rig" because a number from a machine they have not
 * seen is a number they cannot read. The timeline is the answer in one glance, and a machine with no
 * recorded attempt is absent rather than shown empty.
 */
export interface RigLine {
  readonly rig: string;
  readonly attempts: number;
  readonly policies: readonly { readonly policy: string; readonly attempts: number; readonly last: string | null }[];
  readonly last: string | null;
}

export function rigTimeline(documents: readonly IndexDocument[]): readonly RigLine[] {
  const byRig = new Map<string, IndexDocument[]>();
  for (const document of documents) {
    if (document.rig === null) continue;
    const list = byRig.get(document.rig) ?? [];
    list.push(document);
    byRig.set(document.rig, list);
  }
  return [...byRig.entries()]
    .map(([rig, list]) => {
      const byPolicy = new Map<string, IndexDocument[]>();
      for (const document of list) {
        const policy = document.policy ?? 'policy not named';
        const entries = byPolicy.get(policy) ?? [];
        entries.push(document);
        byPolicy.set(policy, entries);
      }
      return {
        rig,
        attempts: list.length,
        policies: [...byPolicy.entries()]
          .map(([policy, entries]) => ({
            policy,
            attempts: entries.length,
            last: newest(entries),
          }))
          .sort((left, right) => (left.policy < right.policy ? -1 : 1)),
        last: newest(list),
      };
    })
    .sort((left, right) => right.attempts - left.attempts);
}

/** The newest timestamp among these records, or null when none of them carries one. */
function newest(documents: readonly IndexDocument[]): string | null {
  let best: string | null = null;
  for (const document of documents) {
    if (document.at === null) continue;
    if (best === null || document.at > best) best = document.at;
  }
  return best;
}

/**
 * The change that distinguished each attempt from its parent: `training.device=cuda`.
 *
 * The parent is the previous attempt under the same **policy family**, because that is the comparison
 * an engineer makes — the same policy, one knob moved — and a parent chosen by anything else would
 * attribute somebody else's change to this run. The family is `policy.type` where the composed config
 * names one and the config file otherwise, so two runs of `act` under two config files are still a
 * pair a person compares.
 *
 * A family's attempts are ordered by the time the record claims, and an attempt that is the first
 * under its family has no parent and therefore no change to name: that is a fact about the record
 * rather than an empty diff, and the surface prints it as one.
 */
export function changesFor(
  rows: readonly CorpusRow[],
  composed: ReadonlyMap<string, ReadonlyMap<string, string>>,
  familyOf: ReadonlyMap<string, string | null> = new Map(),
): Map<string, readonly string[]> {
  const keyOf = (row: CorpusRow): string => `${row.source}:${row.id}`;
  const family = (row: CorpusRow): string | null => {
    const named = familyOf.get(keyOf(row));
    if (named !== null && named !== undefined && named !== '') return `policy ${named}`;
    return row.configFile;
  };

  const groups = new Map<string, CorpusRow[]>();
  for (const row of rows) {
    const name = family(row);
    if (name === null) continue;
    const list = groups.get(name) ?? [];
    list.push(row);
    groups.set(name, list);
  }

  const changes = new Map<string, readonly string[]>();
  for (const list of groups.values()) {
    const ordered = [...list].sort((left, right) =>
      (left.recordedAt ?? '') === (right.recordedAt ?? '') ? 0 : (left.recordedAt ?? '') < (right.recordedAt ?? '') ? -1 : 1,
    );
    for (let index = 1; index < ordered.length; index += 1) {
      const parent = composed.get(keyOf(ordered[index - 1]!)) ?? null;
      const child = composed.get(keyOf(ordered[index]!)) ?? null;
      if (parent === null || child === null) continue;
      const moved: string[] = [];
      for (const [key, value] of child) {
        if (parent.get(key) !== value) moved.push(`${key}=${value}`);
      }
      changes.set(keyOf(ordered[index]!), moved);
    }
  }
  return changes;
}
