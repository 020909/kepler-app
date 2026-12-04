/**
 * The recorder, wired to the live rig.
 *
 * Two facts come from the rig and neither is guessed: what the driver is (its own id, its clock
 * domain, its cameras and their calibration dates) and what rate it declares. A rig that is
 * connected but declares no rate is refused with a sentence rather than recorded at a rate this
 * build invented — the cadence check exists to hold a declaration against what the stamps did, and a
 * declaration chosen here would pass itself.
 *
 * The task comes from the card under `tasks/`, the same file the teleprompter shows, because a take
 * is recorded against a written protocol rather than against whatever the person says at the arm.
 */
import { hostname } from 'node:os';
import { parseTaskCard } from '../../shared/task-card.ts';
import { readTaskCard } from '../rig/card.ts';
import type { RigSession } from '../rig/session.ts';
import { camerasOf, declaredRate, pushOperator, RecorderSession, type DriverFacts } from './session.ts';
import { TELEOP } from './teleop.ts';

export function liveRecorder(userData: string, rigs: RigSession): RecorderSession {
  const scripted = pushOperator(0);
  return new RecorderSession({
    userData,
    /** K31 (M7): a person at the keyboard when Drive by hand is on, the scripted walker otherwise. */
    operator: (state, take) => (TELEOP.active ? TELEOP.step(state) : scripted(state, take)),
    lookup: () => {
      const connected = rigs.connected;
      if (connected === null) return null;
      const device = rigs.deviceNow;
      const rate = declaredRate(device);
      if (rate === null || rate <= 0) {
        return {
          refusal: `the rig is connected but declares no rate, so a recording would have no rate to check its own stamps against: ${connected.name} reported no control period and no camera${device === null ? ', and no device at all' : ''}`,
        };
      }
      const names = device?.declaredLimits?.map((limit) => limit.joint) ?? [];
      const facts: DriverFacts = {
        name: connected.name,
        simulation: connected.simulation,
        rigId: device?.serials.arm ?? `${connected.simulation ? 'sim' : 'rig'}-${hostname()}`,
        kind: device?.serials.arm == null ? 'simulated' : 'device',
        clock: device?.clockDomain ?? 'not declared by the driver',
        declaredFps: rate,
        cameras: camerasOf(device),
        jointNames: names.length > 0 ? names : Array.from({ length: rigs.capabilitiesNow?.joints ?? 0 }, (_, at) => `q${at}`),
      };
      return { driver: rigs, facts };
    },
    task: async () => {
      try {
        const card = await readTaskCard();
        const parsed = parseTaskCard(card.text);
        if (!parsed.ok) return { task: '', refusal: parsed.refusal };
        return { task: parsed.card.task, refusal: null };
      } catch (error) {
        return { task: '', refusal: error instanceof Error ? error.message : 'the task card could not be read' };
      }
    },
  });
}
