/**
 * The four bands, computed.
 *
 * Band one is a line diff. Band two composes the file before and the file after through the
 * same resolver the Code station already uses, and prints the leaves that moved with the band
 * that moved them. Band three is the vocabulary: the dataset declares a shape for its actions
 * and its state, and a config that disagrees with it fails at load rather than at the loss
 * curve. Band four is one verdict, and it is never `would run` when band three objected.
 */
import { readFile } from 'node:fs/promises';
import type { ComposedChange, ComposedChangeRequest, ComposedMove, TextChange } from '../../shared/change.ts';
import { renderChange } from '../../shared/config.ts';
import { readDatasetIndex } from '../lerobot/index.ts';
import { composeConfig } from './index.ts';

export class ChangeRefusal extends Error {
  readonly code: 'unreferenced-model-edit' | 'unreadable-config';
  constructor(code: ChangeRefusal['code'], message: string) {
    super(message);
    this.code = code;
    this.name = 'ChangeRefusal';
  }
}

function lines(text: string): string[] {
  /** One trailing newline is a file convention, not a changed line. */
  return text.replace(/\n$/, '').split('\n');
}

/**
 * Band one, line by line. A character diff would be prettier and would lie about scope: the
 * number a person needs is the line the change lands on.
 */
export function textChanges(before: string, after: string): TextChange[] {
  const left = lines(before);
  const right = lines(after);
  const changes: TextChange[] = [];
  const longest = Math.max(left.length, right.length);
  for (let index = 0; index < longest; index += 1) {
    const was = left[index] ?? null;
    const now = right[index] ?? null;
    if (was === now) continue;
    changes.push({ line: index + 1, before: was, after: now });
  }
  return changes;
}

/** The dimension-ish keys a config states about its own vocabulary. */
const DIMENSION_KEYS = ['action_dim', 'state_dim', 'n_action', 'n_state', 'action_dimension'];

function dimensionOf(entries: readonly { path: string; resolvedValue: string | null }[], key: string): number | null {
  const entry = entries.find((candidate) => candidate.path.split('.').at(-1) === key);
  if (entry === undefined || entry.resolvedValue === null) return null;
  const value = Number(entry.resolvedValue);
  return Number.isFinite(value) ? value : null;
}

export async function composeChange(request: ComposedChangeRequest): Promise<ComposedChange> {
  /**
   * The gate the product exists for: a model may propose, and its proposal carries the
   * reference that justifies it or it does not land. This check is before anything is read,
   * so an unreferenced edit is refused rather than half-computed.
   */
  if (request.author?.kind === 'model') {
    const reference = request.author.reference?.trim() ?? '';
    if (reference === '') {
      throw new ChangeRefusal(
        'unreferenced-model-edit',
        'this change came from a model with no reference behind it, so Kepler will not compute a consequence for it: a model edit must name the proposal, paper or line it came from',
      );
    }
  }

  let before: string;
  try {
    before = await readFile(request.file, 'utf8');
  } catch {
    throw new ChangeRefusal('unreadable-config', `Kepler could not read ${request.file}, so there is nothing to change`);
  }

  const text = textChanges(before, request.after);

  const context = {
    file: request.file,
    ...(request.cli === undefined ? {} : { cli: request.cli }),
    ...(request.env === undefined ? {} : { env: request.env }),
    ...(request.roots === undefined ? {} : { roots: request.roots }),
  };

  let afterComposed;
  try {
    afterComposed = await composeConfig({ ...context, text: request.after });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return {
      file: request.file,
      text,
      composed: [],
      vocabulary: [],
      verdict: {
        kind: 'would-fail-at-load',
        sentence: `would fail at load: the file does not parse after this change (${reason})`,
        reason,
      },
    };
  }
  const beforeComposed = await composeConfig({ ...context, text: before });

  /** Band two: every leaf whose composed value the change moves, and the band that moved it. */
  const beforeByPath = new Map(beforeComposed.entries.map((entry) => [entry.path, entry]));
  const composed: ComposedMove[] = [];
  for (const entry of afterComposed.entries) {
    const was = beforeByPath.get(entry.path) ?? null;
    /**
     * A leaf is in this band if anything about it moved: the composed value, the band that
     * decided it, or the file's own value. `batch_size: 64 → 128` under `--batch_size 32`
     * composes to 32 either way, and the fact worth printing is that the file's 128 never
     * reaches the run.
     */
    if (
      was !== null &&
      was.resolvedValue === entry.resolvedValue &&
      was.source === entry.source &&
      was.fileValue === entry.fileValue
    ) {
      continue;
    }
    composed.push({
      path: entry.path,
      before: was?.resolvedValue ?? null,
      after: entry.resolvedValue,
      source: entry.source,
      origin: entry.origin,
      changesRun: was === null || was.resolvedValue !== entry.resolvedValue,
      /**
       * The sentence names the flag that decided the value, because `64 → 32` from a file
       * and `64 → 32` from `--batch_size` are different facts about the same number.
       */
      sentence:
        was === null
          ? `${entry.path}: ${entry.resolvedValue ?? 'unset'} (added, ${describe(entry.source, entry.origin)})`
          : entry.source !== 'file' && entry.origin !== null
            ? `${entry.path}: ${entry.resolvedValue ?? 'unset'} → ${entry.resolvedValue ?? 'unset'} (from ${entry.origin}, not from the file)`
            : `${entry.path}: ${was.resolvedValue ?? 'unset'} → ${entry.resolvedValue ?? 'unset'} (${describe(
                entry.source,
                entry.origin,
              )})`,
    });
  }
  for (const entry of beforeComposed.entries) {
    if (afterComposed.entries.some((candidate) => candidate.path === entry.path)) continue;
    composed.push({
      path: entry.path,
      before: entry.resolvedValue,
      after: null,
      source: entry.source,
      origin: entry.origin,
      sentence: `${entry.path}: ${entry.resolvedValue ?? 'unset'} → removed`,
      changesRun: true,
    });
  }

  /** Band three: the vocabulary, in sentences, from the dataset the launch would read. */
  const vocabulary: string[] = [];
  let dimensionClash: string | null = null;
  if (request.dataset !== undefined && request.dataset !== '') {
    const index = await readDatasetIndex(request.dataset).catch(() => null);
    if (index !== null) {
      const declared = {
        action: index.info.features['action']?.shape?.[0] ?? null,
        state: index.info.features['observation.state']?.shape?.[0] ?? null,
      };
      for (const key of DIMENSION_KEYS) {
        const keyed = key.startsWith('action') || key === 'n_action' ? 'action' : key.startsWith('state') || key === 'n_state' ? 'state' : null;
        if (keyed === null) continue;
        const wasBefore = dimensionOf(beforeComposed.entries, key);
        const isAfter = dimensionOf(afterComposed.entries, key);
        const datasetDim = declared[keyed];
        if (datasetDim === null) continue;
        if (isAfter === null) {
          vocabulary.push(`the config declares no ${key}, and the dataset declares ${datasetDim}`);
          continue;
        }
        if (isAfter === datasetDim) continue;
        const sentence =
          wasBefore === null
            ? `${key} ${isAfter}, dataset declares ${datasetDim}`
            : `${key} ${wasBefore} → ${isAfter}, dataset declares ${datasetDim}`;
        vocabulary.push(sentence);
        dimensionClash ??= sentence;
      }
      const names = index.info.features['action']?.names;
      const actionNames = Array.isArray(names?.[0]) ? (names[0] as string[]) : null;
      if (actionNames !== null && declared.action !== null) {
        vocabulary.push(`the dataset names ${declared.action} action dimensions: ${actionNames.join(', ')}`);
      }
    }
  }

  /** Band four. An unresolved interpolation or a dimension clash fails before anything runs. */
  const unresolved = afterComposed.unresolved;
  let verdict: ComposedChange['verdict'];
  if (unresolved.length > 0) {
    verdict = {
      kind: 'would-fail-at-load',
      sentence: `would fail at load: ${unresolved.length === 1 ? 'one key does not resolve' : `${unresolved.length} keys do not resolve`} (${unresolved.join(', ')})`,
      reason: `unresolved: ${unresolved.join(', ')}`,
    };
  } else if (dimensionClash !== null) {
    verdict = {
      kind: 'would-fail-at-load',
      sentence: `would fail at load: ${dimensionClash}`,
      reason: dimensionClash,
    };
  } else if (!composed.some((move) => move.changesRun)) {
    verdict = {
      kind: 'would-run-change-nothing',
      sentence:
        composed.length === 0
          ? 'would run and change nothing: the composed config is what it already is'
          : `would run and change nothing: the file moved (${composed.map((move) => move.path).join(', ')}) and the composition did not`,
      reason: 'the change moves no composed value',
    };
  } else {
    const moving = composed.filter((move) => move.changesRun);
    verdict = {
      kind: 'would-run',
      sentence: `would run: ${moving.length === 1 ? 'one composed value moves' : `${moving.length} composed values move`} (${moving
        .slice(0, 2)
        .map((move) => move.path)
        .join(', ')}${moving.length > 2 ? ', …' : ''})`,
      reason: moving.map((move) => move.path).join(', '),
    };
  }

  return { file: request.file, text, composed, vocabulary, verdict };
}

function describe(source: ComposedMove['source'], origin: string | null): string {
  if (origin === null) return source === 'file' ? 'from the file' : `from the ${source}`;
  return `from ${origin}, not from the file`;
}

export { renderChange };
