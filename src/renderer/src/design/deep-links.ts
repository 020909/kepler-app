/**
 * Deep links: a run, an episode and a finding each have an address.
 *
 * The reason a product needs these is the sentence "look at this". Without an address, a person
 * who found the lie in a joint has to describe three clicks and a folder; with one, the finding is
 * a string a chat message can carry and the window can open.
 *
 * The scheme is `kepler://` and the shapes are fixed and small on purpose:
 *
 *   kepler://run/<run id>
 *   kepler://episode/<episode index>
 *   kepler://finding/<finding id>
 *
 * Parsing is strict: an unknown kind, an empty id or a trailing query is refused rather than
 * half-read, because a link that opens the wrong view is worse than a link that opens none.
 */
import type { StationId } from './shell.ts';
import type { ObjectRef } from './object-selection.ts';
import { refId } from './object-selection.ts';

export type DeepLinkKind = 'run' | 'episode' | 'finding';

export interface DeepLink {
  readonly kind: DeepLinkKind;
  readonly id: string;
}

export const DEEP_LINK_KINDS: readonly DeepLinkKind[] = ['run', 'episode', 'finding'];

const SCHEME = 'kepler://';

export function formatLink(link: DeepLink): string {
  return `${SCHEME}${link.kind}/${encodeURIComponent(link.id)}`;
}

export function parseLink(text: string): DeepLink | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith(SCHEME)) return null;
  const rest = trimmed.slice(SCHEME.length);
  if (rest.includes('?') || rest.includes('#')) return null;
  const parts = rest.split('/');
  if (parts.length !== 2) return null;
  const [kind, raw] = parts;
  if (kind === undefined || raw === undefined) return null;
  if (!DEEP_LINK_KINDS.includes(kind as DeepLinkKind)) return null;
  let id: string;
  try {
    id = decodeURIComponent(raw);
  } catch {
    return null;
  }
  if (id === '') return null;
  return { kind: kind as DeepLinkKind, id };
}

/** The station a link opens, and the object it selects once it is there. */
export interface DeepLinkRoute {
  readonly station: StationId;
  readonly ref: ObjectRef;
}

export function routeOf(link: DeepLink): DeepLinkRoute {
  switch (link.kind) {
    case 'run':
      return { station: 'replay', ref: { kind: 'run', id: link.id } };
    case 'episode':
      return { station: 'visualise', ref: { kind: 'episode', id: link.id } };
    case 'finding':
      return { station: 'project', ref: { kind: 'finding', id: link.id } };
  }
}

/** The link for an object, when the object has one. A joint does not: it is not a thing you send. */
export function linkOf(ref: ObjectRef): DeepLink | null {
  if (ref.kind === 'run' || ref.kind === 'episode' || ref.kind === 'finding') return { kind: ref.kind, id: ref.id };
  return null;
}

/** A stable string for a route, used as the id a test and a log line compare against. */
export function routeId(route: DeepLinkRoute): string {
  return `${route.station}/${refId(route.ref)}`;
}

/** Every link in a body of text, for a surface that renders prose with addresses in it. */
export function linksIn(text: string): readonly DeepLink[] {
  const found: DeepLink[] = [];
  for (const word of text.split(/\s+/)) {
    const link = parseLink(word.replace(/[),.;]+$/, ''));
    if (link !== null) found.push(link);
  }
  return found;
}
