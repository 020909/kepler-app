/**
 * One object, everywhere. The window selects a link, a joint, a run or a frame once, and the tree,
 * the inspector and the agent's context all read the same id.
 *
 * Selection used to be each surface's own state: the tree highlighted a link, the inspector showed
 * whatever it had last been handed, and the agent's question described a third thing. A product
 * whose surfaces disagree about what is on screen is a product where every number needs a caption
 * saying which object it came from. So the id is resolved once, here, into the three readings the
 * surfaces render, and a store with three subscribers makes "one selection" a fact rather than a
 * convention.
 *
 * The store is deliberately tiny and outside React: a selection is one string, and the fan-out is
 * a pure function of it and the index it resolves against.
 */
import { useSyncExternalStore } from 'react';

export type ObjectKind = 'link' | 'joint' | 'run' | 'frame' | 'episode' | 'finding';

export interface ObjectRef {
  readonly kind: ObjectKind;
  readonly id: string;
}

export const OBJECT_KINDS: readonly ObjectKind[] = ['link', 'joint', 'run', 'frame', 'episode', 'finding'];

export const OBJECT_KIND_LABELS: Readonly<Record<ObjectKind, string>> = {
  link: 'link',
  joint: 'joint',
  run: 'run',
  frame: 'frame',
  episode: 'episode',
  finding: 'finding',
};

/** The one id a selection travels as. It is readable, because it appears in links and logs. */
export function refId(ref: ObjectRef): string {
  return `${ref.kind}:${ref.id}`;
}

export function parseRef(id: string): ObjectRef | null {
  const cut = id.indexOf(':');
  if (cut <= 0) return null;
  const kind = id.slice(0, cut) as ObjectKind;
  if (!OBJECT_KINDS.includes(kind)) return null;
  const rest = id.slice(cut + 1);
  return rest === '' ? null : { kind, id: rest };
}

/** What a surface needs to know about the object in view, resolved once and read three ways. */
export interface ResolvedObject {
  readonly ref: ObjectRef;
  /** The tree's path from the root, so a tree can open to it and highlight it. */
  readonly treePath: readonly string[];
  /** The inspector's title and detail rows, each naming where the value came from. */
  readonly rows: readonly { readonly label: string; readonly value: string; readonly source?: string | undefined }[];
  /** The sentence the agent's context carries: the object, its id and what it is a part of. */
  readonly agentContext: string;
}

export interface ObjectIndex {
  readonly links?: readonly { readonly id: string; readonly parent?: string; readonly massKg?: number | null; readonly source?: string }[];
  readonly joints?: readonly { readonly id: string; readonly parent?: string; readonly type?: string; readonly lower?: number | null; readonly upper?: number | null; readonly unit?: string; readonly source?: string }[];
  readonly runs?: readonly { readonly id: string; readonly attempt?: string; readonly status?: string; readonly source?: string }[];
  readonly episodes?: readonly { readonly id: string; readonly frames?: number; readonly source?: string }[];
  readonly findings?: readonly { readonly id: string; readonly code?: string; readonly sentence?: string; readonly source?: string }[];
}

const NOTHING_ROWS = [{ label: 'state', value: 'nothing selected' }] as const;

/** The three readings of one selection. */
export function resolveObject(ref: ObjectRef, index: ObjectIndex = {}): ResolvedObject {
  const id = refId(ref);
  switch (ref.kind) {
    case 'joint': {
      const joint = index.joints?.find((candidate) => candidate.id === ref.id);
      return {
        ref,
        treePath: ['scene', joint?.parent ?? 'robot', ref.id],
        rows:
          joint === undefined
            ? NOTHING_ROWS
            : [
                { label: 'type', value: joint.type ?? 'unknown', source: joint.source },
                { label: 'range', value: joint.lower === null || joint.lower === undefined || joint.upper === null || joint.upper === undefined ? 'not stated' : `${joint.lower} to ${joint.upper} ${joint.unit ?? ''}`.trim(), source: joint.source },
                { label: 'source', value: joint.source ?? 'not stated' },
              ],
        agentContext: `the joint ${joint?.parent ?? 'robot'}/${ref.id} (${id})`,
      };
    }
    case 'link': {
      const link = index.links?.find((candidate) => candidate.id === ref.id);
      return {
        ref,
        treePath: ['scene', link?.parent ?? 'robot', ref.id],
        rows:
          link === undefined
            ? NOTHING_ROWS
            : [
                { label: 'mass', value: link.massKg === null || link.massKg === undefined ? 'not stated' : `${link.massKg} kg`, source: link.source },
                { label: 'source', value: link.source ?? 'not stated' },
              ],
        agentContext: `the link ${link?.parent ?? 'robot'}/${ref.id} (${id})`,
      };
    }
    case 'run': {
      const run = index.runs?.find((candidate) => candidate.id === ref.id);
      return {
        ref,
        treePath: ['runs', ref.id],
        rows:
          run === undefined
            ? NOTHING_ROWS
            : [
                { label: 'attempt', value: run.attempt ?? 'not stated', source: run.source },
                { label: 'status', value: run.status ?? 'not stated', source: run.source },
              ],
        agentContext: `the run ${ref.id}`,
      };
    }
    case 'episode': {
      const episode = index.episodes?.find((candidate) => candidate.id === ref.id);
      return {
        ref,
        treePath: ['episodes', ref.id],
        rows:
          episode === undefined
            ? NOTHING_ROWS
            : [
                { label: 'frames', value: episode.frames === undefined ? 'not stated' : String(episode.frames), source: episode.source },
              ],
        agentContext: `episode ${ref.id}`,
      };
    }
    case 'finding': {
      const finding = index.findings?.find((candidate) => candidate.id === ref.id);
      return {
        ref,
        treePath: ['findings', ref.id],
        rows:
          finding === undefined
            ? NOTHING_ROWS
            : [
                { label: 'code', value: finding.code ?? 'not stated', source: finding.source },
                { label: 'sentence', value: finding.sentence ?? 'not stated' },
              ],
        agentContext: `the finding ${finding?.code ?? ref.id}`,
      };
    }
    case 'frame':
      return {
        ref,
        treePath: ['timeline', ref.id],
        rows: [{ label: 'frame', value: ref.id }],
        agentContext: `frame ${ref.id}`,
      };
  }
}

let current: ObjectRef | null = null;
const listeners = new Set<() => void>();

/** Selects one object. Every surface subscribed through `useSelectedObject` reads it on the next render. */
export function selectObject(ref: ObjectRef | null): void {
  current = ref;
  for (const listener of listeners) listener();
}

export function selectedObject(): ObjectRef | null {
  return current;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The selection, as the tree, the inspector and the agent all read it. */
export function useSelectedObject(): ObjectRef | null {
  return useSyncExternalStore(subscribe, selectedObject, selectedObject);
}

/** For a test and for a window that is closing: the selection is per window, not per folder. */
export function clearSelection(): void {
  selectObject(null);
}
