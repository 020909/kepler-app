/**
 * The four jobs a coordinated investigation can hand out, and the tools each one may use.
 *
 * A role is not a second prompt with a different name. It is a **tool subset plus a brief**, and the
 * subset is enforced where the call is resolved rather than suggested in the brief: a `sim-auditor`
 * that asked for `test_model` would spend GPU time the investigation never approved, so the runtime
 * refuses the name and says which lane does not have it. That refusal is what makes the four lanes a
 * division of labour rather than four copies of one agent.
 *
 * The lists are by name, so a role never holds a tool object that could drift from the catalogue. A
 * name that no longer exists simply matches nothing, and a lane that asks for one gets a refusal at
 * call resolution. `tests/operation-coordinator.test.ts` exercises that refusal for the data lane;
 * the role lists are not a second catalogue and are not checked against one at build time.
 */
import type { OperationRoleId } from '../../shared/operation.ts';
import { OPERATION_ROLE_IDS, OPERATION_ROLE_TITLES } from '../../shared/operation.ts';
import type { AgentTool } from './tools.ts';

export interface OperationRole {
  readonly id: OperationRoleId;
  /** The name a person sees on the lane, and the one the parent's record carries. */
  readonly title: string;
  /** What this lane is for, in the words the model is given. */
  readonly brief: string;
  /** The tools this lane may call; anything else is refused by name. */
  readonly allows: readonly string[];
}

export const OPERATION_ROLES: Readonly<Record<OperationRoleId, OperationRole>> = {
  'data-curator': {
    id: 'data-curator',
    title: OPERATION_ROLE_TITLES['data-curator'],
    brief:
      'You look after the dataset side of an investigation. Read the take table, the ledger and the dataset metadata, ' +
      'and answer with counts and episode numbers. Do not test models, run jobs or edit files; another lane does that.',
    allows: ['inspect_dataset', 'open_dataset', 'read_take_table', 'read_take_ledger', 'read_outcomes', 'search_datasets', 'import_results'],
  },
  'sim-auditor': {
    id: 'sim-auditor',
    title: OPERATION_ROLE_TITLES['sim-auditor'],
    brief:
      'You look after the simulation side. Run the audit checks, read the verdicts they wrote, compare a rollout with the ' +
      'recording it imitates, and name the physical cause you can support. Do not test models or edit files.',
    allows: ['scan_audit', 'attributeFailure', 'read_verdicts', 'sim_to_real', 'proposePhysicalFix', 'inspect_dataset'],
  },
  'eval-judge': {
    id: 'eval-judge',
    title: OPERATION_ROLE_TITLES['eval-judge'],
    brief:
      'You look after the measurements. Read the run sheet, the model-test reports and the attempt history, and say what a ' +
      'number means and what it cannot support. Testing a model spends GPU time and is not yours to start.',
    allows: ['read_run_sheet', 'model_test_report', 'model_test_status', 'read_attempt_history', 'search_attempts', 'read_outcomes'],
  },
  'patch-architect': {
    id: 'patch-architect',
    title: OPERATION_ROLE_TITLES['patch-architect'],
    brief:
      'You look after the change. Read the code and the folder, then propose one reviewable edit and say what would make it ' +
      'wrong. Do not run commands or tests; a proposal is not a write, and a person accepts it.',
    allows: ['read_file', 'search_code', 'list_files', 'propose_edit'],
  },
};

export { OPERATION_ROLE_IDS };

/** The most lanes one investigation may start, so a prompt cannot become a crowd. */
export const LANES_MAX = 4;

/** The most lanes that run at the same moment; the rest wait their turn. */
export const LANES_PARALLEL = 2;

export function roleOf(id: OperationRoleId): OperationRole {
  return OPERATION_ROLES[id];
}

/** The tools a lane may see, in the catalogue's own order. */
export function toolsForRole(role: OperationRole, tools: readonly AgentTool[]): readonly AgentTool[] {
  const allowed = new Set(role.allows);
  return tools.filter((one) => allowed.has(one.spec.name));
}
