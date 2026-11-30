/**
 * The sandbox: a scored profile per command, so approval is not the only line of defence.
 *
 * `sandbox-exec` is the free, local option on macOS — no daemon, no container, no kernel
 * extension. The profile this builds denies everything by default, allows reads (a build must
 * read its toolchain and its sources), and allows **writes only inside the project, the temp
 * folder and the device files a shell needs**. Network is off unless the command declared it.
 *
 * Three things are true at once and the code says them rather than hiding them:
 *
 * 1. `sandbox-exec` is **deprecated**, and Apple may remove it. When the binary is gone or its
 *    probe fails, a command runs unsandboxed and the transcript says so in a row of its own. A
 *    silent fallback would be a boundary that quietly is not there.
 * 2. It is **not a security boundary against a determined attacker** who already has code
 *    execution inside the sandbox. It is a boundary against an agent doing something plausible
 *    and wrong: a write to `~/.ssh`, an `rm -rf ..`, a curl nobody asked for.
 * 3. A **false denial is worse than no sandbox**, because a lane that gets denied doing its job
 *    learns to switch the sandbox off. So the allowlist carries every path the toolchain this
 *    repository runs actually needs, each with the reason it is there.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const SANDBOX_EXEC = '/usr/bin/sandbox-exec';

/**
 * Reads the profile allows anywhere: a toolchain is spread over the whole system, and a build
 * that cannot read `/usr/lib` is not a sandbox, it is a broken machine. Reads are not the
 * boundary here — writes and sockets are.
 */
const READABLE_ANYWHERE = true;

/**
 * Writes the toolchain needs outside the project and the temp folder, each with its reason.
 *
 * A false denial here does not make anything safer; it makes a lane turn the sandbox off. So
 * every entry below is a cache a build rewrites, never a place a person keeps anything.
 */
export const TOOLCHAIN_WRITES: readonly { readonly path: string; readonly why: string }[] = [
  { path: '~/Library/Caches', why: 'node, Electron and vitest rewrite their caches here; a suite that cannot is a suite nobody runs under the sandbox' },
  { path: '~/Library/pnpm', why: 'the pnpm store and its metadata: a workspace re-resolves its links on every run' },
  { path: '~/.cargo', why: 'cargo writes its registry lock and incremental cache beside the registry it reads' },
  { path: '~/.cache', why: 'the conventional cache folder for python, ruff and uv' },
  { path: '~/Library/Application Support/uv', why: "uv's own environment cache, which the provisioned interpreter lives under" },
  { path: '~/.capy/work', why: "this build's demo, claim and bundle fixtures write their scratch workspaces here, and a suite the sandbox cannot run is a suite a lane switches the sandbox off to run" },
];

/** Device files a shell writes to, so an ordinary pipeline is not a denial. */
const DEVICE_WRITES = ['/dev/null', '/dev/stdout', '/dev/stderr', '/dev/dtracehelper', '/dev/tty'];

function quote(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function expand(candidate: string): string {
  return candidate.startsWith('~/') ? path.join(os.homedir(), candidate.slice(2)) : candidate;
}

export interface ProfileOptions {
  /** The project root: the only place a command may write with intent. */
  readonly root: string;
  /** Whether the command declared that it needs the network. */
  readonly network: boolean;
  /** Folders a caller needs beyond the defaults. Each is a decision, so it is named. */
  readonly extraWrites?: readonly string[];
}

/**
 * The profile itself, as text.
 *
 * `(deny default)` first and every allowance after it, because a profile written the other way
 * round — allow, then deny — is one whose gaps are decided by ordering rather than by intent.
 */
export function buildProfile(options: ProfileOptions): string {
  const root = path.resolve(options.root);
  const temp = os.tmpdir();
  /**
   * `path.resolve` does not follow symlinks, and on macOS `/var` is a symlink to `/private/var`:
   * the temp folder's real name is the one the kernel checks, so both spellings go in the
   * profile. This was a false denial of every `mkdtemp` in the suite, which is exactly the
   * failure that teaches a lane to switch the sandbox off.
   */
  const tempReal = ((): string => {
    try {
      return realpathSync.native(temp);
    } catch {
      return temp;
    }
  })();
  const writes = [
    root,
    temp,
    tempReal,
    '/private/tmp',
    '/tmp',
    ...DEVICE_WRITES,
    ...TOOLCHAIN_WRITES.map((entry) => expand(entry.path)),
    ...(options.extraWrites ?? []).map(expand),
  ];
  const unique = [...new Set(writes)];
  const lines = [
    '(version 1)',
    '(deny default)',
    READABLE_ANYWHERE ? '(allow file-read*)' : '(allow file-read* (subpath "/usr"))',
    '(allow process-exec*)',
    '(allow process-fork)',
    '(allow process-info*)',
    '(allow signal)',
    '(allow sysctl-read)',
    /**
     * Electron registers a mach rendezvous port in order to start at all; without `mach-register`
     * a suite that launches the application dies with SIGTRAP under the profile. That is a false
     * denial of the product's own harness, so the operation is allowed and the boundary stays
     * where it matters: the filesystem and the socket.
     */
    '(allow mach-lookup)',
    '(allow mach-register)',
    '(allow iokit-open)',
    '(allow ipc-posix*)',
    '(allow system-socket)',
    '(allow file-write*',
    ...unique.map((entry) => `  (subpath ${quote(entry)})`),
    ')',
    ...(options.network ? ['; declared by the caller: this command may open a socket', '(allow network*)'] : ['; no network: the caller did not declare one']),
    '',
  ];
  return lines.join('\n');
}

let probe: { readonly ok: boolean; readonly note: string | null } | null = null;

/**
 * Whether the kernel on this machine will hold a profile.
 *
 * The probe runs a real command under a real profile rather than checking the file exists,
 * because "the binary is still installed" and "the sandbox still confines" are different claims
 * and only the second one is worth reporting.
 */
export function sandboxSupport(): { readonly ok: boolean; readonly note: string | null } {
  /**
   * The escape hatch, and it is deliberately visible rather than clever: `KEPLER_SANDBOX=off`
   * turns the boundary off for a run, and every command then carries a row saying it ran with the
   * person's own permissions. A lane that has to switch the sandbox off should be able to, and
   * the record should be the place it shows.
   */
  if (process.env['KEPLER_SANDBOX'] === 'off') {
    return {
      ok: false,
      note: 'the sandbox is off for this session (KEPLER_SANDBOX=off), so the command ran with your own permissions',
    };
  }
  if (probe !== null) return probe;
  if (!existsSync(SANDBOX_EXEC)) {
    probe = {
      ok: false,
      note: `this machine has no ${SANDBOX_EXEC}, so the command ran with your own permissions and no sandbox`,
    };
    return probe;
  }
  /**
   * The probe is a shell under the same shape as a real profile — deny by default, reads allowed —
   * and writes refused. A stricter probe than the product uses would fail for a reason that is not
   * the one being asked about.
   */
  const result = spawnSync(
    SANDBOX_EXEC,
    ['-p', '(version 1)(deny default)(allow file-read*)(allow process-exec)', '/bin/sh', '-c', 'exit 0'],
    {
      timeout: 5_000,
      encoding: 'utf8',
    },
  );
  if (result.error !== undefined || result.status !== 0) {
    probe = {
      ok: false,
      note: `\`${SANDBOX_EXEC}\` is installed but would not hold a profile (${result.error?.message ?? `exit ${String(result.status)}`}), so the command ran unsandboxed`,
    };
    return probe;
  }
  probe = { ok: true, note: null };
  return probe;
}

export interface SandboxPlan {
  readonly kind: 'sandbox-exec' | 'none';
  /** The profile file, when one was written. The caller removes it when the command ends. */
  readonly profileFile: string | null;
  /** Why the sandbox did not apply, when it did not. Printed, never swallowed. */
  readonly note: string | null;
  readonly network: boolean;
}

/** Write the profile for one command. The file is deleted by `disposeProfile` when it ends. */
export async function planSandbox(options: ProfileOptions): Promise<SandboxPlan> {
  const support = sandboxSupport();
  if (!support.ok) return { kind: 'none', profileFile: null, note: support.note, network: options.network };
  const folder = await mkdtemp(path.join(os.tmpdir(), 'kepler-sbx-'));
  const profileFile = path.join(folder, 'profile.sb');
  await writeFile(profileFile, buildProfile(options), 'utf8');
  return { kind: 'sandbox-exec', profileFile, note: null, network: options.network };
}

export async function disposeProfile(plan: SandboxPlan): Promise<void> {
  if (plan.profileFile === null) return;
  await rm(path.dirname(plan.profileFile), { recursive: true, force: true }).catch(() => undefined);
}

/**
 * The denials a command's own output names.
 *
 * A sandbox denial arrives as an ordinary errno in the child's stderr — `sh: /Users/x/.ssh/id: 
 * Operation not permitted` — so the record can say which path the kernel refused rather than
 * leaving a person with a bare exit code and no idea what happened.
 */
export function denialsIn(output: string): { readonly path: string; readonly denied: string }[] {
  const found: { path: string; denied: string }[] = [];
  for (const line of output.split('\n')) {
    if (!/Operation not permitted|Permission denied|Read-only file system/.test(line)) continue;
    const denial = /Operation not permitted/.test(line)
      ? 'Operation not permitted'
      : /Read-only file system/.test(line)
        ? 'Read-only file system'
        : 'Permission denied';
    // The path is the token before the colon that introduces the errno, whichever way the tool
    // spelled it: `/bin/sh: /Users/x/y: Operation not permitted`.
    const match = /([/~][^\s:]*):\s*(?:Operation not permitted|Permission denied|Read-only file system)/.exec(line);
    if (match?.[1] === undefined) continue;
    if (found.some((entry) => entry.path === match[1])) continue;
    found.push({ path: match[1]!.replace(/^.*?:\s*/, ''), denied: denial });
  }
  return found;
}
