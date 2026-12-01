/**
 * The deployment gate: an envelope no wider than the model, a watchdog fast enough to matter,
 * and a dry run that never applies a command.
 *
 * Everything here is simulation-labelled. The envelope is checked against the embodiment's own
 * limits, so a deployment cannot declare a wider range than the model has; the watchdog is a
 * heartbeat age, not a promise; the histogram is the measured latency of commands that were
 * computed and compared, never applied.
 */
import type { Embodiment } from '../../shared/embodiment/types.ts';
import type { CompatibilityReport, DryRunResult, EnvelopeFinding, PolicyIo, SafetyEnvelope } from '../../shared/deploy/types.ts';

export function validateEnvelope(envelope: SafetyEnvelope, embodiment: Embodiment): readonly EnvelopeFinding[] {
  const findings: EnvelopeFinding[] = [];
  for (const limit of envelope.limits) {
    const joint = embodiment.joints.find((candidate) => candidate.name === limit.joint);
    if (joint === undefined) {
      findings.push({ code: 'UNKNOWN_JOINT', sentence: `the envelope names ${limit.joint}, which this embodiment does not have` });
      continue;
    }
    const lower = joint.limits?.lower ?? null;
    const upper = joint.limits?.upper ?? null;
    if (lower !== null && limit.lower < lower) findings.push({ code: 'ENVELOPE_WIDER_THAN_MODEL', sentence: `${limit.joint} lower ${limit.lower} is below the model's ${lower}` });
    if (upper !== null && limit.upper > upper) findings.push({ code: 'ENVELOPE_WIDER_THAN_MODEL', sentence: `${limit.joint} upper ${limit.upper} is above the model's ${upper}` });
  }
  if (envelope.watchdogMs > 100) findings.push({ code: 'WATCHDOG_TOO_SLOW', sentence: `a ${envelope.watchdogMs} ms watchdog is slower than the 100 ms ceiling this beta accepts` });
  if (envelope.geofence.min.some((value, index) => value >= (envelope.geofence.max[index] ?? value))) findings.push({ code: 'GEOFENCE_INVERTED', sentence: 'the geofence minimum is not below its maximum on every axis' });
  return findings;
}

export function watchdogHalt(heartbeatAgeMs: number, watchdogMs: number): { readonly halt: boolean; readonly sentence: string } {
  return heartbeatAgeMs > watchdogMs
    ? { halt: true, sentence: `no heartbeat for ${heartbeatAgeMs} ms, past the ${watchdogMs} ms watchdog: motion stops` }
    : { halt: false, sentence: `heartbeat ${heartbeatAgeMs} ms old, inside the ${watchdogMs} ms watchdog` };
}

export function clampCommand(value: number, lower: number, upper: number): { readonly value: number; readonly clamped: boolean } {
  if (value < lower) return { value: lower, clamped: true };
  if (value > upper) return { value: upper, clamped: true };
  return { value, clamped: false };
}

export function latencyHistogram(samples: readonly number[]): { readonly p50: number; readonly p95: number; readonly p99: number } {
  if (samples.length === 0) return { p50: 0, p95: 0, p99: 0 };
  const sorted = [...samples].sort((a, b) => a - b);
  const at = (fraction: number): number => sorted[Math.min(sorted.length - 1, Math.floor(fraction * sorted.length))] ?? 0;
  return { p50: at(0.5), p95: at(0.95), p99: at(0.99) };
}

export function compatibility(policy: PolicyIo, embodiment: Embodiment): CompatibilityReport {
  const channels = embodiment.actionSpace.channels.length;
  const fields = [
    { field: 'action dimension', ok: policy.actionDimension === channels, sentence: `policy speaks ${policy.actionDimension}, embodiment has ${channels} channels` },
    { field: 'unit', ok: embodiment.actionSpace.channels.every((channel) => channel.unit === policy.unit || channel.unit === 'unitless'), sentence: `policy unit ${policy.unit} against ${embodiment.actionSpace.channels.map((channel) => channel.unit).join(', ')}` },
    { field: 'rate', ok: policy.rateHz > 0, sentence: `policy rate ${policy.rateHz} Hz` },
  ];
  return { ok: fields.every((field) => field.ok), fields };
}

export function dryRun(samples: readonly number[], commands: number): DryRunResult {
  const { p50, p95, p99 } = latencyHistogram(samples);
  return { simulated: true, commands, p50Ms: p50, p95Ms: p95, p99Ms: p99, sentence: `simulated deployment: ${commands} commands, p95 ${p95.toFixed(1)} ms, nothing applied` };
}
