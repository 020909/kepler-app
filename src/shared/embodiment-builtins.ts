/** The renderer's view of the four published models: counts and the unknowns, no model data. */
import type { Embodiment } from './embodiment/types.ts';

export interface BuiltinModelUnknown {
  readonly feature: string;
  readonly reason: string;
  readonly line: number | null;
}

export interface BuiltinModelView {
  readonly id: string;
  readonly label: string;
  readonly kind: Embodiment['kind'];
  readonly links: number;
  readonly joints: number;
  readonly channels: number;
  readonly capabilities: readonly string[];
  readonly unsupported: readonly BuiltinModelUnknown[];
}

export interface BuiltinModelsView {
  readonly models: readonly BuiltinModelView[];
  readonly root: string;
  readonly sentence: string;
}
