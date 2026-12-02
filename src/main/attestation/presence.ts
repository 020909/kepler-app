/**
 * The person at the machine, made structural rather than remembered.
 *
 * The specification's sentence is the reason this module exists: *"the agent never holds the key and
 * cannot invoke the biometric, which is what makes the signature evidence."* If any code path that a
 * model can reach can sign, the signature is a checkbox and a stranger is right to ignore it.
 *
 * So presence is not a flag a caller sets. It is the answer to a question this module actually asks
 * the machine — a dialog on macOS, a terminal confirmation elsewhere — and the answer travels inside
 * the signed statement. `kepler verify` refuses an attestation that says no human was at the machine,
 * which is what turns "we do not sign silently" from a promise into something a reader can check.
 *
 * With no terminal and no window (CI), the answer is **no** and the sentence says so. A build that
 * cannot ask is a build that cannot sign, and that is the intended behaviour rather than a gap.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** What the machine answered, and how it was asked. `none` is an answer, not an error. */
export interface HumanPresence {
  readonly present: boolean;
  /** What asked, in the words of what actually asked: a dialog, a terminal, or nobody. */
  readonly how: 'osascript-dialog' | 'terminal' | 'none';
  readonly at: string;
  /** The sentence for a refusal, or null when somebody was there. */
  readonly absent: string | null;
}

const NOBODY =
  'no person answered at this machine, so this build will not sign: a signature made without somebody present records a key rather than a decision';

/**
 * An automated render asks nobody, and says so.
 *
 * `KEPLER_PRESENCE=absent` exists for a harness that drives the real window on a machine whose screen
 * belongs to a person: a dialog raised by a render is a window on their desktop, which the build
 * forbids. It can only ever make signing harder — there is no value that grants a signature — and the
 * answer it records is the true one for a run nobody is sitting in front of.
 *
 * The gate is `KEPLER_HIDDEN=1`: the flag that keeps a window off a screen. A launch that draws
 * nothing is a launch nobody can answer a dialog on, so asking nobody is what the machine would
 * honestly answer — and it was the packaged smoke's problem that it could not say so. The variable
 * was once refused outside a checkout, which left the packaged run raising a real dialog on the
 * owner's screen at the moment it was clicked and recording whichever button the next person to
 * touch the Mac pressed. Hiding the window has to be enough, because a hidden window is the one case
 * where there is provably nobody to ask.
 */
function askedNone(): boolean {
  if (process.env['KEPLER_PRESENCE'] !== 'absent') return false;
  return process.env['KEPLER_HIDDEN'] === '1';
}

/**
 * Asks the machine whether a person is there.
 *
 * macOS gets a real dialog, which is the prompt the specification means and the one a person can see.
 * Anything else gets a terminal confirmation, and a process with neither gets `present: false` — the
 * honest answer when there is nobody to ask, and the one CI gives.
 */
export async function requestHuman(options: { readonly what?: string; readonly platform?: NodeJS.Platform } = {}): Promise<HumanPresence> {
  const at = new Date().toISOString();
  const what = options.what ?? 'Kepler is about to sign a claim bundle with your key';
  const platform = options.platform ?? process.platform;
  if (askedNone()) {
    return { present: false, how: 'none', at, absent: `${NOBODY} (this render asked nobody, and a render may not put a dialog on a person's screen)` };
  }
  if (platform === 'darwin') {
    try {
      const script = `display dialog ${JSON.stringify(`${what}. Only a person at this machine can authorise it.`)} buttons {"Cancel", "Sign"} default button "Sign" with title "Kepler" with icon caution`;
      /**
       * The dialog is a dialog, and the record says so. It is not a Touch ID prompt and this build has
       * no biometric check: nothing here holds a key in the Secure Enclave, so nobody should read
       * `how` as a stronger claim than "somebody clicked a button an agent could not click for them".
       */
      await run('/usr/bin/osascript', ['-e', script], { timeout: 120_000 });
      return { present: true, how: 'osascript-dialog', at, absent: null };
    } catch {
      return { present: false, how: 'none', at, absent: NOBODY };
    }
  }
  if (process.stdin.isTTY !== true) {
    return { present: false, how: 'none', at, absent: `${NOBODY} (this process has no terminal to ask in)` };
  }
  process.stdout.write(`${what}. Type "sign" to authorise it: `);
  const answer = await new Promise<string>((resolve) => {
    process.stdin.once('data', (chunk) => resolve(String(chunk).trim()));
  });
  if (answer !== 'sign') {
    return { present: false, how: 'none', at, absent: NOBODY };
  }
  return { present: true, how: 'terminal', at, absent: null };
}

/** The line the signed statement carries, so a verifier can print who was there and how. */
export function presenceLine(presence: HumanPresence): string {
  if (!presence.present) return 'no person at the machine: this signature records a key, not a decision';
  return presence.how === 'terminal'
    ? `a person confirmed at a terminal on ${presence.at.slice(0, 10)}`
    : `a person confirmed at the machine on ${presence.at.slice(0, 10)}`;
}
