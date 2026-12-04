/**
 * The deploy station's arithmetic, and the halt that has to reach past it.
 *
 * Deployment in this beta is **simulated**: a mock target, a dry run that computes commands and never
 * applies them, and a supervisor with a watchdog. What makes that honest rather than decorative is
 * that the same refusals the arm gate enforces are the ones the surface shows — an unacknowledged
 * target, an envelope wider than the model, and a dry run that never ran are three distinct reasons
 * and each is named.
 *
 * `HaltArbiter` is the other half: a stop that only works from one screen is not a stop. It installs
 * exactly one keydown listener for the life of the window, reads its state from the object rather
 * than from the closure that registered it, and a test counts the listeners rather than dispatching
 * two keys in order — jsdom flushes React between dispatches, so the two-key test passes against the
 * stale-closure bug this is written to avoid.
 */
import type { CompatibilityReport, DryRunResult, SafetyEnvelope } from '../../../../shared/deploy/types.ts';

/** The target a beta can honestly offer: something that refuses to move. */
export interface MockTarget {
  readonly kind: 'mock';
  /** What the mock is, in the words the surface shows next to every control. */
  readonly sentence: string;
  readonly joints: number;
}

export const MOCK_TARGET: MockTarget = {
  kind: 'mock',
  sentence: 'a mock controller: it accepts a command, clamps it, and applies nothing to any machine',
  joints: 2,
};

/**
 * What a dry run needs to be a measurement rather than a claim: a run to sample the mock
 * controller's round trip, and the number of commands that run would compute.
 */
export interface DryRunEvidence {
  readonly samples: readonly number[];
  readonly commands: number;
}

/**
 * The compatibility row's sentence when there is no policy, which is every project in this beta:
 * no surface loads one, nothing in the bridge carries one, and the export in `main/deploy` is
 * reached only by its own gate. A row that said *no report has been produced* told a person the app
 * had failed; the fact is that there is nothing to compare the target with.
 */
export const NO_POLICY =
  'no policy is loaded, and this beta has no way to load one, so there is nothing to check against this target';

export interface DeployState {
  readonly target: MockTarget;
  readonly envelope: SafetyEnvelope | null;
  /** The findings a validator produced for the envelope, which is why an envelope alone is not enough. */
  readonly envelopeFindings: readonly { readonly code: string; readonly sentence: string }[];
  readonly compatibility: CompatibilityReport | null;
  readonly dryRun: DryRunResult | null;
  /** Why pressing the dry run produced nothing, when it could not: a dry run is a measurement. */
  readonly dryRunRefusal?: string | null;
  readonly acknowledged: boolean;
  readonly armed: boolean;
  readonly halted: boolean;
  readonly haltReason: string | null;
  /** The policy file that would be deployed, by name. */
  readonly policy: string | null;
  /**
   * True when this state was built by a capture fixture rather than by a project. The surface says
   * so in words, because a picture of a latched stop nobody can reach otherwise is evidence only if
   * the frame admits what it is.
   */
  readonly fixture?: boolean;
}

export interface ChecklistItem {
  readonly id: 'acknowledged' | 'envelope' | 'compatibility' | 'dry-run';
  readonly label: string;
  readonly ok: boolean;
  /** What is missing, in the words the gate refuses with. */
  readonly sentence: string;
}

/** The four things a target needs before it may arm, in the order a person does them. */
export function checklist(state: DeployState): readonly ChecklistItem[] {
  const findings = state.envelopeFindings.length;
  return [
    {
      id: 'acknowledged',
      label: 'acknowledged',
      ok: state.acknowledged,
      sentence: state.acknowledged ? 'a person acknowledged that this deployment is simulated' : 'nobody has acknowledged that this is a simulated deployment',
    },
    {
      id: 'envelope',
      label: 'envelope',
      ok: state.envelope !== null && findings === 0,
      sentence: state.envelope === null ? 'no safety envelope is attached' : findings === 0 ? 'the envelope is inside the model’s own limits' : `the envelope has ${findings} finding${findings === 1 ? '' : 's'}: ${state.envelopeFindings[0]?.sentence ?? ''}`,
    },
    {
      id: 'compatibility',
      label: 'compatibility',
      ok: state.compatibility?.ok === true,
      sentence:
        state.compatibility === null
          ? NO_POLICY
          : state.compatibility.ok
            ? 'the policy speaks this target’s shapes, units and rate'
            : (state.compatibility.fields.find((field) => !field.ok)?.sentence ?? 'the compatibility report is not clean'),
    },
    {
      id: 'dry-run',
      label: 'dry run',
      ok: state.dryRun !== null,
      /** Once the button has been pressed, the row repeats the refusal rather than forgetting it. */
      sentence: state.dryRun === null ? (state.dryRunRefusal ?? 'no dry run has passed') : state.dryRun.sentence,
    },
  ];
}

/** Why a target may not arm, or null when it may. One sentence, naming the first thing missing. */
export function armRefusalFor(state: DeployState): string | null {
  const missing = checklist(state).find((item) => !item.ok);
  if (missing === undefined) return null;
  return `this target is not armed: ${missing.sentence}`;
}

/** What the HALT control says it will do, before it is pressed. */
export function haltLabel(state: DeployState): string {
  if (state.halted) return 'Halted';
  return state.armed ? 'Halt' : 'Halt (nothing is armed)';
}

/**
 * The halt, reachable from anywhere in the window.
 *
 * One listener for the window's life, state read from this object rather than captured, and a halt
 * that is a latch: only an explicit acknowledge clears it. `Esc` is the key because it is the one key
 * nothing else in the product claims while a deployment is active.
 */
export class HaltArbiter {
  private target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;
  private installed: (() => void) | null = null;
  private listeners = 0;
  private state = { active: false, halted: false, reason: null as string | null };

  constructor(target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'> = window) {
    this.target = target;
  }

  /** How many keydown listeners this arbiter has registered, which a test asserts is one. */
  get listenerCount(): number {
    return this.listeners;
  }

  /** Whether a deployment is active, which is what makes the key meaningful rather than global. */
  get isActive(): boolean {
    return this.state.active && !this.state.halted;
  }

  get halted(): boolean {
    return this.state.halted;
  }

  get reason(): string | null {
    return this.state.reason;
  }

  arm(): void {
    this.state = { active: true, halted: false, reason: null };
  }

  disarm(): void {
    this.state = { active: false, halted: false, reason: null };
  }

  /**
   * The stop itself. Idempotent, and it keeps the **first** reason: a latch records why it first
   * closed, and a later press overwriting that would lose the fact the person needs most.
   */
  halt(reason = 'halted from the keyboard'): void {
    if (!this.state.active) return;
    if (this.state.halted) return;
    this.state = { active: true, halted: true, reason };
  }

  /** The only thing that clears a latched stop. */
  acknowledge(): void {
    if (!this.state.halted) return;
    this.state = { active: true, halted: false, reason: null };
  }

  install(): () => void {
    if (this.installed !== null) return this.installed;
    const listener = (event: Event): void => {
      const key = (event as KeyboardEvent).key;
      /** Read from `this.state`, never from a closure over the render that installed the listener. */
      if (key === 'Escape' && this.state.active && !this.state.halted) {
        (event as KeyboardEvent).preventDefault();
        this.halt('halted from the keyboard');
      }
    };
    this.target.addEventListener('keydown', listener);
    this.listeners += 1;
    this.installed = () => {
      this.target.removeEventListener('keydown', listener);
      this.listeners = Math.max(0, this.listeners - 1);
      this.installed = null;
    };
    return this.installed;
  }
}

/** The one arbiter this window has. A station asks it; it does not own a second one. */
export const HALT: HaltArbiter = new HaltArbiter();
