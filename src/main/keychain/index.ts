/**
 * The macOS login keychain, reached through `security`, and nothing else.
 *
 * One module, because there is one keychain. Two things about it are hard-won rather than obvious.
 *
 * **The secret never travels in an argv.** The argument form is readable through `ps` by anything
 * running as the same person for as long as the call takes, and the earlier provider-key module used
 * it and wrote the limitation down rather than fixing it. Omitting the value does not solve it either:
 * `add-generic-password -w` with no password **prompts twice**, which makes the call interactive and
 * is exactly what hangs a headless helper — it answered in 161 ms from a plain node process and
 * blocked indefinitely inside the test runner, from the same code. So the command goes through
 * `security -i`, the tool's own interpreter, with the whole line on stdin: no argv, no prompt.
 *
 * **An item is keyed on its service *and* its account.** Saving the same service under a second
 * account with `-U` adds an item rather than replacing the first, and `find-generic-password -s` then
 * answers with whichever it finds first — a replaced credential that keeps being used and a person
 * who cannot see why. So a write clears the service first, and a clear deletes until the service
 * answers nothing.
 *
 * Everything takes a runner so a test can drive the whole path without spawning `security` and
 * without touching the credential the person on this machine actually saved.
 */
import { spawn } from 'node:child_process';

export interface KeychainAnswer {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** `security` with the arguments it was given and, when there is one, what went to its stdin. */
export type KeychainRun = (args: readonly string[], input?: string) => Promise<KeychainAnswer>;

/**
 * A keychain that never answers is a surface that spins forever, so an unanswered call is a refusal
 * with a sentence rather than a promise that stays pending. Ten seconds is generous for a local
 * command and short enough that somebody notices the message.
 */
export const KEYCHAIN_TIMEOUT_MS = 10_000;

export const runSecurity: KeychainRun = (args, input) =>
  new Promise<KeychainAnswer>((resolve, reject) => {
    const child = spawn('security', [...args], {
      stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`the keychain did not answer in ${String(KEYCHAIN_TIMEOUT_MS / 1000)} s`));
    }, KEYCHAIN_TIMEOUT_MS);
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stdout, stderr });
    });
    if (input !== undefined) child.stdin?.end(input);
  });

/**
 * A value as `security -i` reads it: quoted, with the two characters its parser treats as syntax
 * escaped. A newline would end the command line, so a secret containing one is refused rather than
 * truncated into a different secret that happens to start the same way.
 */
function quoted(value: string): string {
  if (/[\n\r]/.test(value)) throw new Error('a keychain value cannot contain a line break');
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** The last real sentence `security` printed, without its prompts, or null. */
function complaint(stderr: string): string | null {
  const lines = stderr
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.endsWith(':') && !line.startsWith('password data'));
  return lines.length === 0 ? null : (lines[lines.length - 1] ?? null);
}

/** Whose credential this is, or null when no item holds the service. Never the secret. */
export async function describeSecret(service: string, run: KeychainRun = runSecurity): Promise<{ account: string } | null> {
  const answer = await run(['find-generic-password', '-s', service]).catch(() => null);
  if (answer === null || answer.code !== 0) return null;
  const account =
    /"acct"<blob>="([^"]*)"/.exec(answer.stdout)?.[1] ?? /acct="([^"]*)"/.exec(answer.stdout)?.[1] ?? null;
  return account === null ? null : { account };
}

/** The secret, or null when it is not there. `account` narrows to one owner when there is more than one. */
export async function readSecret(
  service: string,
  options: { readonly account?: string | null; readonly run?: KeychainRun } = {},
): Promise<string | null> {
  const run = options.run ?? runSecurity;
  if (options.account !== undefined && options.account !== null) {
    const owner = await describeSecret(service, run);
    if (owner === null || owner.account !== options.account) return null;
  }
  const answer = await run(['find-generic-password', '-s', service, '-w']).catch(() => null);
  if (answer === null || answer.code !== 0) return null;
  const secret = answer.stdout.replace(/\n$/, '');
  return secret === '' ? null : secret;
}

/**
 * Write or replace the service's item.
 *
 * Clearing the service first is what keeps one item per service: `-U` updates an item it can match,
 * and it matches on service *and* account.
 */
export async function writeSecret(
  service: string,
  account: string,
  secret: string,
  run: KeychainRun = runSecurity,
): Promise<void> {
  if (account.trim() === '' || secret.trim() === '') {
    throw new Error('a keychain item needs an account and a secret, and one of them is empty');
  }
  await clearSecrets(service, run);
  const command = `add-generic-password -U -a ${quoted(account)} -s ${quoted(service)} -w ${quoted(secret)}\n`;
  const answer = await run(['-i'], command);
  if (answer.code !== 0) {
    throw new Error(`the keychain refused it: ${complaint(answer.stderr) ?? `security exited ${String(answer.code)}`}`);
  }
}

/**
 * Remove every item under the service.
 *
 * `security` deletes one per call, and a machine that has saved under two accounts holds two, so this
 * keeps going until the service answers nothing. Bounded, because an item that will not delete is a
 * finding rather than a reason to spin.
 */
export async function clearSecrets(service: string, run: KeychainRun = runSecurity): Promise<boolean> {
  let removed = false;
  for (let pass = 0; pass < 16; pass += 1) {
    const answer = await run(['delete-generic-password', '-s', service]).catch(() => null);
    if (answer === null || answer.code !== 0) break;
    removed = true;
  }
  return removed;
}

/** Whether the service holds an item, without reading the secret at all. */
export async function hasSecret(
  service: string,
  options: { readonly account?: string | null; readonly run?: KeychainRun } = {},
): Promise<boolean> {
  const owner = await describeSecret(service, options.run);
  if (owner === null) return false;
  return options.account === undefined || options.account === null || owner.account === options.account;
}

/** Remove one account's item, leaving any other account's alone. */
export async function deleteSecret(
  service: string,
  options: { readonly account?: string | null; readonly run?: KeychainRun } = {},
): Promise<boolean> {
  const run = options.run ?? runSecurity;
  const args = options.account === undefined || options.account === null
    ? ['delete-generic-password', '-s', service]
    : ['delete-generic-password', '-a', options.account, '-s', service];
  const answer = await run(args).catch(() => null);
  return answer !== null && answer.code === 0;
}
