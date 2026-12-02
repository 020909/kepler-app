/**
 * The SSH target: a contract, marked `later`, that refuses rather than pretending.
 *
 * A second remote is the obvious next question — a university cluster, a lab machine, a workstation
 * under a desk — and the answer this beta gives is that it is **not built**. What is built is the
 * shape of the answer: the fields a target needs, and a probe that says which one is missing rather
 * than disabling a button with no reason. That is the difference between a feature that is late and
 * a feature that quietly does nothing.
 *
 * The probe is deliberately unable to succeed. A `configured: true` target still refuses, with the
 * sentence that says SSH is `later`, because a probe that could return "ready" would be a promise
 * this build cannot keep and a test that would have to lie about.
 */

export type SshStatus = 'later';

export const SSH_STATUS: SshStatus = 'later';

/** The fields a target needs. Every one of them is required, and every one is named when missing. */
export interface SshTarget {
  /** `host` or `host:port`, as `ssh` itself takes it. */
  readonly host: string;
  readonly user: string;
  /** The interpreter on the far side, by absolute path. */
  readonly python: string;
  /** Where a job writes, by absolute path. */
  readonly workspace: string;
}

export type SshField = keyof SshTarget;

export type SshProbe =
  | { readonly ok: false; readonly code: 'NOT_CONFIGURED'; readonly field: SshField; readonly sentence: string }
  | { readonly ok: false; readonly code: 'LATER'; readonly sentence: string };

const FIELD_ORDER: readonly SshField[] = ['host', 'user', 'python', 'workspace'];

const FIELD_SENTENCE: Readonly<Record<SshField, string>> = {
  host: 'no SSH host is configured',
  user: 'no SSH user is configured',
  python: 'no remote interpreter is configured',
  workspace: 'no remote workspace is configured',
};

/**
 * Whether a target could run a job, which this build answers with a refusal either way.
 *
 * A partial configuration names the **first** missing field rather than the list, because that is the
 * one a person fills in next; a complete one gets the honest sentence about the rung being `later`.
 */
export function probeSshTarget(config: Partial<Record<SshField, unknown>>): SshProbe {
  for (const field of FIELD_ORDER) {
    const value = config[field];
    if (typeof value !== 'string' || value.trim() === '') {
      return { ok: false, code: 'NOT_CONFIGURED', field, sentence: `${FIELD_SENTENCE[field]}: set ssh.${field} before this target can be probed` };
    }
  }
  return {
    ok: false,
    code: 'LATER',
    sentence: 'the SSH target is configured but marked later: this beta trains on Kaggle only, so nothing is sent to a machine of your own',
  };
}

/** The line a surface shows beside the rung, so `later` is visible before anyone configures it. */
export function sshStatusSentence(): string {
  return 'SSH and Slurm targets are later: the recipe and the contract exist, the transport does not, and a job sent to either would fail at the first connection';
}
