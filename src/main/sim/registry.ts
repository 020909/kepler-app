/** The four published models as simulator adapters, resolved in one place. */
import path from 'node:path';
import type { SimulatorAdapter } from '../../shared/adapters/types.ts';
import { BUILTIN_MJCF } from '../embodiment/mjcf-builtins.ts';
import { MuJoCoAdapter } from './adapter.ts';
import { DeskSimulator } from './desk.ts';

export interface SimulatorEnvironment {
  readonly python: string;
  readonly script: string;
  /** The Menagerie cache root that holds the four model directories. */
  readonly modelsRoot: string;
}

export function simulatorFor(id: string, environment: SimulatorEnvironment): SimulatorAdapter | null {
  if (id === 'so101') return new DeskSimulator({ python: environment.python, script: environment.script });
  const builtin = BUILTIN_MJCF.find((candidate) => candidate.id === id);
  if (builtin === undefined) return null;
  return new MuJoCoAdapter({
    id: builtin.id,
    name: builtin.label,
    modelPath: path.join(environment.modelsRoot, builtin.directory, builtin.file),
    python: environment.python,
    script: environment.script,
    cwd: path.dirname(environment.script),
  });
}

export function listSimulators(environment: SimulatorEnvironment): readonly SimulatorAdapter[] {
  return BUILTIN_MJCF.map((builtin) => simulatorFor(builtin.id, environment)).filter((adapter): adapter is SimulatorAdapter => adapter !== null);
}