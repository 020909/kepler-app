/**
 * The audit's own door to the failure archetypes.
 *
 * The rules live in `src/shared/archetypes.ts` because the same classification is useful to the
 * report and to a CLI that never imports the main process. This module only adapts an `AuditReport`
 * and a `PhysicsAudit` to that shape, so a caller holding the two reports does not have to know how
 * their flags are spelled.
 */
import type { AuditFlag, AuditReport } from '../../shared/audit.ts';
import type { FailureArchetype, FailureOutcome, MotionFlag } from '../../shared/archetypes.ts';
import { classifyFailures } from '../../shared/archetypes.ts';
import type { PhysicsAudit, PhysicsFlag } from '../../shared/physics-audit.ts';

export interface ClassificationInput {
  readonly audit: AuditReport | { readonly flags: readonly AuditFlag[] };
  readonly physics: PhysicsAudit | { readonly flags: readonly PhysicsFlag[] } | null;
  readonly outcomes: readonly FailureOutcome[];
  readonly motion?: readonly MotionFlag[];
}

/** Classify a pair of reports. Missing physics evidence is an empty list, not an assumed fault. */
export function classifyReports(input: ClassificationInput): FailureArchetype[] {
  return classifyFailures({
    audit: input.audit.flags,
    physics: input.physics?.flags ?? [],
    outcomes: input.outcomes,
    ...(input.motion === undefined ? {} : { motion: input.motion }),
  });
}

export { classifyFailures } from '../../shared/archetypes.ts';
export type { FailureArchetype, FailureOutcome, MotionFlag } from '../../shared/archetypes.ts';
