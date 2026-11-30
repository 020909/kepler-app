/**
 * The catalogue, as a list.
 *
 * There is no tool list in this file, and that is the point: the tools arrive from the registrars
 * that mount their channels, so a tool cannot exist without a surface. What is here is the two things
 * a list nobody wrote still needs — a view for the pane, and a check that two registrars did not
 * claim one name.
 */
import type { OperationCatalogueView, OperationToolSpec } from '../../shared/operation.ts';
import { NO_PROVIDER } from '../../shared/operation.ts';
import type { PayloadClass } from '../../shared/ai.ts';
import type { AgentTool } from './tools.ts';

/** What the pane prints about the model: its name, whether it is a script, and the sentence. */
export interface CatalogueModel {
  readonly provider: string | null;
  readonly scripted: boolean;
  readonly sentence: string;
}

/** What the pane lists: every tool, the surface it is, and what is wired up behind it. */
export function catalogueView(
  tools: readonly AgentTool[],
  model: CatalogueModel | null,
  ceiling: PayloadClass,
): OperationCatalogueView {
  const specs: OperationToolSpec[] = tools.map((one) => one.spec);
  return {
    tools: specs,
    provider: model?.provider ?? null,
    scripted: model?.scripted ?? false,
    sentence: model?.sentence ?? NO_PROVIDER,
    ceiling,
  };
}

/**
 * Names claimed twice.
 *
 * A duplicate is not a cosmetic problem: the runtime resolves a call by name, so the second tool
 * would silently shadow the first and a model asking for one surface would get another. Two lanes
 * adding a tool under the same name is exactly the collision this build has paid for before.
 */
export function duplicateToolNames(tools: readonly AgentTool[]): readonly string[] {
  const seen = new Set<string>();
  const doubled: string[] = [];
  for (const one of tools) {
    if (seen.has(one.spec.name)) doubled.push(one.spec.name);
    seen.add(one.spec.name);
  }
  return doubled;
}

/** The names, in catalogue order, for a refusal that has to name what exists. */
export function toolNames(tools: readonly AgentTool[]): readonly string[] {
  return tools.map((one) => one.spec.name);
}
