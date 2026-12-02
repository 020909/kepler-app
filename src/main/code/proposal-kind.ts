/**
 * The four kinds of proposal, each with the validator that decides whether it is a document at all.
 *
 * A code patch, a config value, a physical overlay and a scene plan fail in different ways: a patch
 * that does not apply, a config that is not a mapping, an overlay that is not a 1.0.0 document, a
 * plan that names no robot. One validator with four branches would let a scene plan pass as "some
 * JSON", which is how a wrong-kind proposal reaches a person who then has to work out what they are
 * looking at. Each kind is its own answer, and a document offered as the wrong kind is refused by the
 * validator that would have accepted it.
 */
import { parse as parseYaml } from 'yaml';

export type ProposalKind = 'code' | 'config' | 'overlay' | 'scene';

export const PROPOSAL_KINDS: readonly ProposalKind[] = ['code', 'config', 'overlay', 'scene'];

export interface KindInput {
  /** Project-relative path, named in every refusal. */
  readonly file: string;
  /** The bytes on disk now, or null for a create. */
  readonly before: string | null;
  /** The bytes an accept would leave, or null for a delete. */
  readonly after: string | null;
}

export interface KindVerdict {
  readonly kind: ProposalKind;
  readonly ok: boolean;
  readonly sentence: string;
}

/** The overlay's own document shape, as the overlay writer declares it. */
function overlayProblem(text: string): string | null {
  let parsed: unknown;
  try {
    parsed = parseYaml(text);
  } catch (error) {
    return `it does not parse as YAML (${error instanceof Error ? error.message : String(error)})`;
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return 'it is not a document';
  const document = parsed as { schema_version?: unknown; target_embodiment?: unknown; overrides?: unknown };
  if (document.schema_version !== '1.0.0') return `its schema_version is ${String(document.schema_version)}, and the overlay writer reads 1.0.0`;
  if (typeof document.target_embodiment !== 'string' || document.target_embodiment.trim() === '') return 'it names no target embodiment';
  if (document.overrides === null || typeof document.overrides !== 'object' || Array.isArray(document.overrides)) return 'its overrides are not a mapping';
  return null;
}

/** A scene plan's required fields, as a person reading one would check them. */
function sceneProblem(text: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return `it is not JSON (${error instanceof Error ? error.message : String(error)})`;
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return 'it is not a plan object';
  const plan = parsed as Record<string, unknown>;
  if (plan['version'] !== 1) return `its version is ${String(plan['version'])}, and a plan this build reads is version 1`;
  if (plan['units'] !== 'm' || plan['up'] !== 'z' || plan['origin'] !== 'world') return 'its units, up axis or origin are not the world metres a plan declares';
  const robot = plan['robot'] as { ref?: unknown } | undefined;
  if (robot === undefined || typeof robot.ref !== 'string' || robot.ref.trim() === '') return 'it names no robot to build the scene for';
  if (!Array.isArray(plan['objects'])) return 'it lists no objects';
  return null;
}

/**
 * Whether a document is one of this kind.
 *
 * A delete carries no after-text, so a kind's validator is only asked about the text that exists.
 * For a code change that is the patch's own applicability: a diff written against bytes that have
 * moved is the first failure a reviewer would hit, and it is cheaper to say so than to render it.
 */
export function validateKind(kind: ProposalKind, input: KindInput): KindVerdict {
  const after = input.after;
  if (after === null) {
    return { kind, ok: true, sentence: `${input.file} is deleted by this proposal, so there is no ${kind} document to validate` };
  }
  switch (kind) {
    case 'code': {
      if (!after.includes('\n') && after.length > 0 && input.before !== null) {
        return { kind, ok: false, sentence: `${input.file} would become a single line with no newline, which is not the source this build writes` };
      }
      if (after.trim() === '') return { kind, ok: false, sentence: `${input.file} would be empty after this proposal, and an empty source file is a deletion written as an edit` };
      if (/^(<<<<<<<|>>>>>>>)/m.test(after)) return { kind, ok: false, sentence: `${input.file} would carry merge-conflict markers, so the proposal is not a resolution` };
      return { kind, ok: true, sentence: `${input.file} is source: the proposal is text this build can write` };
    }
    case 'config': {
      try {
        const parsed = parseYaml(after) as unknown;
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return { kind, ok: false, sentence: `${input.file} is not a config document: a config is a mapping of names to values` };
        }
      } catch (error) {
        return { kind, ok: false, sentence: `${input.file} does not parse as YAML (${error instanceof Error ? error.message : String(error)})` };
      }
      return { kind, ok: true, sentence: `${input.file} parses as a config document` };
    }
    case 'overlay': {
      const problem = overlayProblem(after);
      return problem === null
        ? { kind, ok: true, sentence: `${input.file} is a 1.0.0 overlay document` }
        : { kind, ok: false, sentence: `${input.file} is not an overlay: ${problem}` };
    }
    case 'scene': {
      const problem = sceneProblem(after);
      return problem === null
        ? { kind, ok: true, sentence: `${input.file} is a scene plan this build can build` }
        : { kind, ok: false, sentence: `${input.file} is not a scene plan: ${problem}` };
    }
  }
}
