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
 * **An item is keyed on its service *and* its account, and the keychain holds one item per
 * (service, account) pair.** Two consequences, both of them load-bearing.
 *
 * First, `find-generic-password -s` alone answers with whichever item it finds first, so a service
 * that holds several accounts cannot be read by naming the service and hoping. Every read that cares
 * which account it is reading passes `-a <account>` and lets `security` do the matching, and so does
 * every presence check: `hasSecret(A)` answering "yes" because B exists is the same defect wearing a
 * different hat.
 *
 * Second, a write must delete only the account it is about to write, never the service. `-U` matches
 * on service *and* account, so writing B under a service that already holds A leaves A in place —
 * which is correct for the provider keys, where one service holds one item per provider, and is the
 * reason an OpenAI key saved today no longer wipes the Anthropic key saved yesterday. A caller whose
 * service genuinely holds one item, such as the Kaggle credential, clears the service itself before
 * the write so a changed account name cannot leave a stale item behind; `clearSecrets` is that path
 * and remains the forget-everything one.
 *
 * Everything takes a runner so a test can drive the whole path without spawning `security` and
 * without touching the credential the person on this machine actually saved.
 */
import { spawn } from 'node:child_process';
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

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

const spawnSecurity: KeychainRun = (args, input) =>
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
/**
 * Off macOS there is no `security`, so the same five commands are answered from one JSON file that
 * only its owner may read (0600, in a 0700 folder), as provider keys already are off macOS. The file
 * speaks the `security` dialect this module sends, so every caller works unchanged on Linux.
 */
export function fileSecurity(file: string): KeychainRun {
  type Item = { service: string; account: string; secret: string };
  const load = (): Item[] => {
    try {
      const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
      return Array.isArray(parsed) ? (parsed as Item[]).filter((one) => typeof one?.service === 'string' && typeof one?.account === 'string' && typeof one?.secret === 'string') : [];
    } catch {
      return [];
    }
  };
  const save = (items: readonly Item[]): void => {
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const staging = `${file}.${String(process.pid)}.tmp`;
    writeFileSync(staging, `${JSON.stringify(items, null, 2)}\n`, { mode: 0o600 });
    chmodSync(staging, 0o600);
    renameSync(staging, file);
  };
  const flag = (args: readonly string[], name: string): string | null => {
    const at = args.indexOf(name);
    return at >= 0 ? (args[at + 1] ?? null) : null;
  };
  const words = (line: string): string[] => {
    const out: string[] = [];
    const pattern = /"((?:[^"\\]|\\.)*)"|(\S+)/g;
    for (const match of line.matchAll(pattern)) out.push(match[1] !== undefined ? match[1].replace(/\\(.)/g, '$1') : (match[2] ?? ''));
    return out;
  };
  const answer = (code: number, stdout = '', stderr = ''): KeychainAnswer => ({ code, stdout, stderr });
  const notFound = answer(44, '', 'security: SecKeychainSearchCopyNext: The specified item could not be found in the keychain.\n');
  const one = (args: readonly string[]): KeychainAnswer => {
    const [command] = args;
    const service = flag(args, '-s');
    const account = flag(args, '-a');
    const items = load();
    const matches = (item: Item): boolean => item.service === service && (account === null || item.account === account);
    if (command === 'find-generic-password') {
      const item = items.find(matches);
      if (item === undefined) return notFound;
      return args.includes('-w') ? answer(0, `${item.secret}\n`) : answer(0, `    "acct"<blob>="${item.account}"\n    "svce"<blob>="${item.service}"\n`);
    }
    if (command === 'delete-generic-password') {
      const at = items.findIndex(matches);
      if (at < 0) return notFound;
      items.splice(at, 1);
      save(items);
      return answer(0);
    }
    if (command === 'add-generic-password') {
      const secret = flag(args, '-w');
      if (service === null || account === null || secret === null) return answer(1, '', 'add-generic-password needs -a, -s and -w\n');
      save([...items.filter((item) => !(item.service === service && item.account === account)), { service, account, secret }]);
      return answer(0);
    }
    return answer(1, '', `${String(command)} is not supported off macOS\n`);
  };
  return async (args, input) => {
    if (args[0] === '-i') {
      let last = answer(0);
      for (const line of (input ?? '').split('\n')) {
        if (line.trim() === '') continue;
        last = one(words(line));
        if (last.code !== 0) return last;
      }
      return last;
    }
    return one(args);
  };
}

/** The macOS login keychain through `security`; elsewhere `~/.kepler/keychain.json`, owner-only. */
export const runSecurity: KeychainRun =
  process.platform === 'darwin' ? spawnSecurity : fileSecurity(path.join(homedir(), '.kepler', 'keychain.json'));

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

/**
 * The secret, or null when it is not there. `account` narrows to one owner when there is more than one.
 *
 * The narrowing is `-a` on the lookup rather than a comparison after it: `find-generic-password -s`
 * returns the first item it finds, so reading the service and then checking whose item it was makes a
 * second account read as missing — which is a saved key that quietly does not work.
 */
export async function readSecret(
  service: string,
  options: { readonly account?: string | null; readonly run?: KeychainRun } = {},
): Promise<string | null> {
  const run = options.run ?? runSecurity;
  const account = options.account ?? null;
  const args =
    account === null
      ? ['find-generic-password', '-s', service, '-w']
      : ['find-generic-password', '-a', account, '-s', service, '-w'];
  const answer = await run(args).catch(() => null);
  if (answer === null || answer.code !== 0) return null;
  const secret = answer.stdout.replace(/\n$/, '');
  return secret === '' ? null : secret;
}

/**
 * Write or replace one item, keyed on service and account.
 *
 * Only the same account's previous item is deleted first: `-U` matches on service *and* account, so
 * this is what makes a re-save replace rather than duplicate, and what keeps a write from taking the
 * service's other accounts with it. A service that must hold exactly one item clears the service
 * itself before calling this.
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
  await deleteSecret(service, { account, run });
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
 * finding rather than a reason to spin. This is the forget-everything path: a caller that wants one
 * account gone asks `deleteSecret` instead.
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

/**
 * Whether the service holds an item, without reading the secret at all.
 *
 * An account narrows the question the same way `readSecret` does, and for the same reason: a service
 * with two items must answer about the one it was asked about, not about whichever `security` found
 * first.
 */
export async function hasSecret(
  service: string,
  options: { readonly account?: string | null; readonly run?: KeychainRun } = {},
): Promise<boolean> {
  const run = options.run ?? runSecurity;
  const account = options.account ?? null;
  if (account === null) return (await describeSecret(service, run)) !== null;
  /** No `-w`: presence is the question, so the secret is never read out to answer it. */
  const answer = await run(['find-generic-password', '-a', account, '-s', service]).catch(() => null);
  return answer !== null && answer.code === 0;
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
