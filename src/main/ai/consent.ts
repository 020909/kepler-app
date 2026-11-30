/**
 * What a person has agreed may leave this machine, and when.
 *
 * A consent is not a setting. The ceiling exists because every earlier AI action returned a number —
 * counts, ids, metric names — so `numeric` was enough. A conversation returns prose, and prose is
 * above that ceiling by definition, so the product has to be able to be *given* a higher ceiling by
 * the person, for the conversation path, once, having seen the bytes.
 *
 * Three properties are load bearing.
 *
 * 1. **It is shown before it is granted.** The preview is built by the same code that builds a real
 *    request, so what a person reads is what would be sent, not a description of it.
 * 2. **It is recorded.** Every grant and every withdrawal is a row in the transcript, with its class
 *    and the time, so a later reader of a record knows what was permitted when the record was made.
 * 3. **It is revocable, and withdrawing restores the refusal.** `effective` is a pure function of the
 *    declaration and the grant, so there is no state where a withdrawn consent still admits a payload.
 *
 * And one thing it deliberately cannot do: **grant `secret`.** A key found in the bytes is refused
 * whatever anybody consented to, because this is a permission about prose, not a permission about
 * credentials.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { PayloadClass, ProjectPolicy } from '../../shared/ai.ts';
import { GRANTABLE_CLASSES } from '../../shared/ai.ts';

export interface ConsentEvent {
  readonly at: string;
  /** The class the person granted, or the class that was withdrawn. */
  readonly class: PayloadClass;
  readonly granted: boolean;
  /** What the grant covers, in the person's terms, so a record says what was agreed to. */
  readonly covers: string;
}

export interface ConsentState {
  /** The class in force, or null when nothing has been granted. */
  readonly granted: PayloadClass | null;
  readonly events: readonly ConsentEvent[];
  /** When the consent in force was given, or null. */
  readonly at: string | null;
}

const order = (one: PayloadClass): number => (['numeric', 'redacted', 'raw', 'secret'] as PayloadClass[]).indexOf(one);

/** The higher of two classes. A declaration above a grant is not lowered by the grant. */
export function ceilingOf(declared: PayloadClass, granted: PayloadClass | null): PayloadClass {
  if (granted === null) return declared;
  return order(granted) > order(declared) ? granted : declared;
}

export function consentFile(profile: string): string {
  return path.join(profile, 'agent-consent.json');
}

export class ConsentBook {
  readonly #file: string;
  readonly #clock: () => Date;

  constructor(file: string, clock: () => Date = () => new Date()) {
    this.#file = file;
    this.#clock = clock;
  }

  /** The history and the grant in force. A file that will not parse reads as no consent at all. */
  read(): ConsentState {
    const events = this.#events();
    for (let at = events.length - 1; at >= 0; at -= 1) {
      const event = events[at];
      if (event === undefined) continue;
      return { granted: event.granted ? event.class : null, events, at: event.granted ? event.at : null };
    }
    return { granted: null, events, at: null };
  }

  /**
   * One grant, appended. A class that is not a grantable class is refused by name rather than stored:
   * a file that recorded a consent to `secret` would be a file claiming a permission this product
   * does not have.
   */
  grant(klass: PayloadClass, covers: string): ConsentState {
    if (!GRANTABLE_CLASSES.includes(klass) || klass === 'secret') {
      throw new Error(`there is no consent that covers a ${klass} payload; a key or a token has to leave the folder rather than leave this machine`);
    }
    const event: ConsentEvent = { at: this.#clock().toISOString(), class: klass, granted: true, covers };
    this.#write([...this.#events(), event]);
    return this.read();
  }

  /** Withdrawing is an event, not a deletion: a record that lost the grant could not say it had one. */
  withdraw(): ConsentState {
    const current = this.read();
    if (current.granted === null) {
      throw new Error('no consent is in force, so there is nothing to withdraw');
    }
    const event: ConsentEvent = { at: this.#clock().toISOString(), class: current.granted, granted: false, covers: 'withdrawn by the person at this machine' };
    this.#write([...current.events, event]);
    return this.read();
  }

  /** The ceiling a run is actually held to: the declaration, raised by a live grant and no further. */
  effective(declared: PayloadClass): PayloadClass {
    return ceilingOf(declared, this.read().granted);
  }

  /** The policy a run uses, with its ceiling raised by whatever is in force. */
  policyFor(policy: ProjectPolicy): ProjectPolicy {
    const ceiling = this.effective(policy.ceiling);
    return ceiling === policy.ceiling ? policy : { ...policy, ceiling };
  }

  #events(): ConsentEvent[] {
    try {
      const parsed = JSON.parse(readFileSync(this.#file, 'utf8')) as unknown;
      const events = (parsed as { events?: unknown }).events;
      if (!Array.isArray(events)) return [];
      return events.filter((one): one is ConsentEvent => {
        if (typeof one !== 'object' || one === null) return false;
        const record = one as Record<string, unknown>;
        return typeof record['at'] === 'string' && typeof record['granted'] === 'boolean' && typeof record['class'] === 'string';
      });
    } catch {
      /** A file that is not there is the first launch; a file that will not parse is no consent. */
      return [];
    }
  }

  #write(events: readonly ConsentEvent[]): void {
    mkdirSync(path.dirname(path.resolve(this.#file)), { recursive: true });
    writeFileSync(this.#file, `${JSON.stringify({ events }, null, 2)}\n`, 'utf8');
  }
}
