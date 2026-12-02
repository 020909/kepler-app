/**
 * Whether the robot a result was measured on is still the robot it was measured on.
 *
 * A claim's seven pins fix the policy, the sample and the machine, and none of them fixes the body.
 * An overlay is the one file that changes the body without touching the model: one friction value
 * edited into `.kepler/overlay.v1.yaml` is a different robot wearing the same name, so a comparison
 * measured before the edit is about a machine that no longer exists. The digest travels in the
 * comparison and this file reads it back against the overlay on disk.
 *
 * The digest covers the whole overlay document rather than the parameters the run happened to use,
 * because "which values did this run touch" is a question nobody can answer after the fact: a run
 * that loaded a joint's friction also loaded its damping, and pinning one of the two would let the
 * other move in silence.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parse } from 'yaml';
import { hashBytes } from '../hashing/blake3.ts';
import { canonicalJson } from '../claim/index.ts';
import type { EmbodimentPin } from '../../shared/claim.ts';

/** Where the overlay lives, as the overlay writer names it. */
export const OVERLAY_FILE = path.join('.kepler', 'overlay.v1.yaml');

export type EmbodimentStaleCode = 'STALE_EMBODIMENT';

export interface EmbodimentStale {
  readonly code: EmbodimentStaleCode;
  readonly sentence: string;
}

/**
 * The physical identity of an embodiment in a project: its name and the digest of its overlay.
 *
 * An unreadable overlay is an error rather than a null pin. A pin over "whatever the file said when
 * nobody was looking" is worse than no pin, because the claim would then carry a digest that answers
 * a different question than the reader is asking.
 */
export async function pinEmbodiment(root: string, id: string): Promise<EmbodimentPin> {
  const file = path.resolve(root, OVERLAY_FILE);
  let text: string | null;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') text = null;
    else throw error;
  }
  if (text === null) {
    /** No overlay is a physical identity too: the model's own numbers, and adding one is a change. */
    return { id, digest: await digestOf({ overlay: null }) };
  }
  const document = parse(text) as unknown;
  return { id, digest: await digestOf({ overlay: document }) };
}

async function digestOf(value: unknown): Promise<string> {
  return hashBytes(new TextEncoder().encode(canonicalJson(value)));
}

/**
 * Read the overlay again and say whether the embodiment moved under the result.
 *
 * A result that pinned no embodiment is not reported as stale: it never claimed a body, and a
 * refusal for a claim it never made would teach a reader to ignore the code. What it cannot do is
 * catch the edit, and `embodimentAbsence` is the sentence that says so.
 */
export async function checkEmbodiment(
  pin: EmbodimentPin | null | undefined,
  root: string,
): Promise<readonly EmbodimentStale[]> {
  if (pin === null || pin === undefined) return [];
  const current = await pinEmbodiment(root, pin.id);
  if (current.digest === pin.digest) return [];
  return [
    {
      code: 'STALE_EMBODIMENT',
      sentence: `the physical overlay for ${pin.id} changed after this result was measured, so it is a result about a different body: the claim pinned ${pin.digest}, and the overlay on disk is ${current.digest}`,
    },
  ];
}

/** What a surface says about a result that pinned no body, or null when it pinned one. */
export function embodimentAbsence(pin: EmbodimentPin | null | undefined): string | null {
  if (pin !== null && pin !== undefined) return null;
  return 'this result names no embodiment, so an edit to the physical overlay cannot make it stale: there is no body it was measured on';
}
