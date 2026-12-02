/**
 * The five facts the context bar carries, and the rule that says which one a target is.
 *
 * A person should never have to re-derive which robot, which world, which run pair and which target
 * the window is looking at. The facts are stored per project, because two folders are two answers
 * to the same five questions, and they survive a relaunch because re-deriving a run pair from a
 * folder is a read a person has already done.
 *
 * The target is the one fact with a truth condition. `hardware` is not "the beta does not do that"
 * written three ways: it is derived from whether a hardware bridge is actually attached, so the
 * pill cannot claim a robot that is not on the desk. The bar always prints `Simulation only` beside
 * it regardless, because a target is where a job would run and not a claim about what ran.
 */

export type ContextFactId = 'project' | 'embodiment' | 'world' | 'runPair' | 'target';

export const CONTEXT_FACTS: readonly ContextFactId[] = ['project', 'embodiment', 'world', 'runPair', 'target'];

export type TargetId = 'local' | 'remote' | 'hardware';

export const TARGET_LABELS: Readonly<Record<TargetId, string>> = {
  local: 'Local',
  remote: 'Remote',
  hardware: 'Hardware',
};

/** What the target's pill says under each state, in one sentence a person can act on. */
export const TARGET_TITLES: Readonly<Record<TargetId, string>> = {
  local: 'Local · MuJoCo 3.4.0 runs on this machine, one worker at a time',
  remote: 'Remote · a job runs on the configured remote runner; nothing local moves',
  hardware: 'Hardware · a bridge is attached. Commands still stop at the mock target in this beta',
};

export interface ContextFacts {
  readonly project: string | null;
  readonly embodiment: string | null;
  readonly world: string | null;
  readonly runPair: string | null;
  readonly target: TargetId;
}

/** What a target may be, as the shell can observe it. */
export interface TargetAvailability {
  readonly local: boolean;
  readonly remote: boolean;
  readonly hardware: boolean;
}

export const NO_TARGETS: TargetAvailability = { local: false, remote: false, hardware: false };

export const EMPTY_CONTEXT: ContextFacts = {
  project: null,
  embodiment: null,
  world: null,
  runPair: null,
  target: 'local',
};

/**
 * The target a person is pointed at: hardware when a bridge is attached, remote when a runner is
 * configured, local otherwise. Never the other way round — a configured remote that is not running
 * is still the target a launch would use, and hardware is only ever observable.
 */
export function targetOf(available: TargetAvailability): TargetId {
  if (available.hardware) return 'hardware';
  if (available.remote) return 'remote';
  return 'local';
}

export function contextKey(project: string): string {
  return `kepler:context:${project}`;
}

export function loadContext(storage: Pick<Storage, 'getItem'>, project: string): ContextFacts | null {
  let raw: string | null;
  try {
    raw = storage.getItem(contextKey(project));
  } catch {
    return null;
  }
  if (raw === null) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ContextFacts>;
    if (parsed === null || typeof parsed !== 'object') return null;
    const target: TargetId = parsed.target === 'remote' || parsed.target === 'hardware' ? parsed.target : 'local';
    return {
      project,
      embodiment: typeof parsed.embodiment === 'string' ? parsed.embodiment : null,
      world: typeof parsed.world === 'string' ? parsed.world : null,
      runPair: typeof parsed.runPair === 'string' ? parsed.runPair : null,
      target,
    };
  } catch {
    return null;
  }
}

export function saveContext(storage: Pick<Storage, 'setItem'>, facts: ContextFacts): void {
  if (facts.project === null) return;
  try {
    storage.setItem(contextKey(facts.project), JSON.stringify(facts));
  } catch {
    // A store that refuses means the facts do not survive the window. The bar still shows them.
  }
}

/** The facts a project opens with: its own stored answers, or the defaults it can infer. */
export function contextFor(project: string | null, storage: Pick<Storage, 'getItem'>, inferred: Partial<ContextFacts> = {}): ContextFacts {
  if (project === null) return { ...EMPTY_CONTEXT, ...inferred };
  return loadContext(storage, project) ?? { ...EMPTY_CONTEXT, project, ...inferred };
}

/** What a fact prints when nothing has been chosen. Never a blank cell. */
export function factText(id: ContextFactId, facts: ContextFacts): string {
  switch (id) {
    case 'project':
      return facts.project ?? 'no project';
    case 'embodiment':
      return facts.embodiment ?? 'no robot';
    case 'world':
      return facts.world ?? 'no world';
    case 'runPair':
      return facts.runPair ?? 'no run pair';
    case 'target':
      return TARGET_LABELS[facts.target];
  }
}
