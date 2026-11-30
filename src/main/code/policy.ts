/**
 * What is refused by name, and what may run without asking.
 *
 * The refusals are a list of cases with sentences, not a blocklist regex. That distinction is the
 * whole design: a regex that does not match passes silently, and the commands that matter here —
 * `sudo`, a hard reset, an `rm -rf` reaching out of the project, a keychain read — are exactly the
 * ones a clever regex misses and a person would never have approved. So the command is split into
 * its own words first, and each case reads those words. A command no case matches is not refused
 * and is not approved either: it waits for a person.
 *
 * The approval rules are the other half and they are deliberately timid. A rule matches a command
 * that starts with its words and contains none of its forbidden ones, and only a command with no
 * shell operators at all: `pnpm test && rm -rf ~` starts with `pnpm test`, and a surface that
 * matched it would have learned the lesson the refusal list exists to teach.
 */
import os from 'node:os';
import path from 'node:path';
import type { ApprovalRule, CommandRefusal } from '../../shared/code.ts';

/** One command, split at the top level: the words of each simple command it runs in sequence. */
export function segments(command: string): string[][] {
  const result: string[][] = [];
  let words: string[] = [];
  let word = '';
  let quoted: '"' | "'" | null = null;
  let started = false;

  const pushWord = (): void => {
    if (started) words.push(word);
    word = '';
    started = false;
  };
  const pushSegment = (): void => {
    pushWord();
    if (words.length > 0) result.push(words);
    words = [];
  };

  for (let index = 0; index < command.length; index += 1) {
    const char = command[index]!;
    if (quoted !== null) {
      if (char === quoted) quoted = null;
      else if (char === '\\' && quoted === '"') {
        index += 1;
        word += command[index] ?? '';
      } else word += char;
      continue;
    }
    if (char === "'" || char === '"') {
      quoted = char;
      started = true;
      continue;
    }
    if (char === '\\') {
      index += 1;
      word += command[index] ?? '';
      started = true;
      continue;
    }
    if (char === ' ' || char === '\t') {
      pushWord();
      continue;
    }
    if (char === '\n' || char === ';' || char === '|' || char === '&') {
      pushSegment();
      started = false;
      continue;
    }
    word += char;
    started = true;
  }
  pushSegment();
  return result;
}

function expand(token: string, home: string): string {
  if (token === '~') return home;
  if (token.startsWith('~/')) return path.join(home, token.slice(2));
  return token;
}

function looksLikePath(token: string): boolean {
  return token.startsWith('/') || token.startsWith('~') || token.startsWith('.') || token.includes('/');
}

function inside(base: string, target: string): boolean {
  const relative = path.relative(base, target);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

/** Paths that hold a credential rather than a file. Named here so the refusal can name them too. */
const SECRET_MARKERS = [
  '/.ssh/',
  '/.ssh',
  '/.gnupg',
  '/.aws/credentials',
  '/Library/Keychains',
  '.keychain',
  '/.config/gh/hosts.yml',
  '/.netrc',
];

function secretPath(word: string, home: string, root: string): string | null {
  const resolved = path.resolve(root, expand(word, home));
  for (const marker of SECRET_MARKERS) {
    if (resolved.includes(marker) || word.includes(marker)) return resolved;
  }
  if (/\bid_(rsa|ed25519|ecdsa)\b/.test(path.basename(resolved))) return resolved;
  return null;
}

/** `rm` flags, read as flags rather than as a substring: `-rf`, `-fr`, `-r -f`, `--recursive --force`. */
function destructiveRm(words: readonly string[]): { recursive: boolean; force: boolean; targets: string[] } | null {
  if (words[0] !== 'rm') return null;
  let recursive = false;
  let force = false;
  const targets: string[] = [];
  for (const word of words.slice(1)) {
    if (word.startsWith('--')) {
      if (word === '--recursive') recursive = true;
      if (word === '--force') force = true;
      continue;
    }
    if (word.startsWith('-') && word.length > 1) {
      if (word.includes('r') || word.includes('R')) recursive = true;
      if (word.includes('f')) force = true;
      continue;
    }
    targets.push(word);
  }
  return { recursive, force, targets };
}

/**
 * Why this command will not run, or null when a person may be asked about it.
 *
 * Every sentence names what the command would have done and why there is no undo for it. A person
 * reading the refusal should not need to know what the rule was called.
 */
export function classify(command: string, root: string, home: string = os.homedir(), depth = 0): CommandRefusal | null {
  const parts = segments(command);
  for (const words of parts) {
    if (words.length === 0) continue;
    const first = words[0]!;

    if (first === 'sudo' || first === 'doas' || first === 'pkexec' || first === 'su') {
      return {
        code: 'privilege',
        name: first,
        sentence: `this command runs \`${first}\`, which would act as the administrator of this machine; Kepler runs commands as you, with your own permissions, so a command that needs root is a command this surface will not run.`,
      };
    }

    if (first === 'git' && words[1] === 'reset' && words.includes('--hard')) {
      return {
        code: 'history-rewrite',
        name: 'git reset --hard',
        sentence:
          'this command runs `git reset --hard`, which discards every uncommitted change in the project; the undo this surface offers restores a file it wrote, and nothing restores a change that was thrown away.',
      };
    }

    if (first === 'git' && words[1] === 'clean') {
      return {
        code: 'untracked-delete',
        name: 'git clean',
        sentence:
          'this command runs `git clean`, which deletes files git has never seen; those files are exactly the ones nobody can get back, and this project has already lost a build file to that once.',
      };
    }

    const rm = destructiveRm(words);
    if (rm !== null && rm.recursive && rm.force) {
      const outside = rm.targets
        .filter((target) => !target.startsWith('-'))
        .map((target) => path.resolve(root, expand(target, home)))
        .filter((target) => !inside(root, target));
      if (outside.length > 0) {
        return {
          code: 'delete-outside',
          name: 'rm -rf',
          sentence: `this command runs \`rm -rf\` on ${outside.map((target) => `\`${target}\``).join(', ')}, which is outside ${root}; a recursive delete out there is not something this surface can undo.`,
        };
      }
    }

    /**
     * A command a shell was handed as one word — `sh -c "git reset --hard"` — is still that
     * command. The word is split again and read by the same cases, because a refusal that a
     * quoting layer defeats is a refusal that only looks like one.
     */
    if (depth < 2) {
      for (const word of words) {
        if (!word.includes(' ')) continue;
        const nested = classify(word, root, home, depth + 1);
        if (nested !== null) return nested;
      }
    }

    for (const word of words) {
      if (word.startsWith('-') && !looksLikePath(word)) continue;
      if (!looksLikePath(word)) continue;
      const secret = secretPath(word, home, root);
      if (secret !== null) {
        return {
          code: 'secret-path',
          name: 'a credential path',
          sentence: `this command touches \`${secret}\`, which holds a credential rather than a project file; a command that reaches a private key or a keychain is refused by name, and this refusal does not depend on guessing what the command meant to do with it.`,
        };
      }
    }

    if (first === 'security') {
      const reads = words.find((word) =>
        ['find-generic-password', 'find-internet-password', 'dump-keychain', 'export'].includes(word),
      );
      if (reads !== undefined) {
        return {
          code: 'secret-path',
          name: 'security',
          sentence: `this command runs \`security ${reads}\`, which reads a stored password or a whole keychain; the application reaches the keychain through its own channel, and a command that would print a secret into a transcript is refused.`,
        };
      }
    }
  }
  return null;
}

/**
 * The rules a person reads at the top of the pane, and edits.
 *
 * They are stored with the profile rather than compiled in, because a rule list a person cannot
 * change is a policy they cannot audit. Defaults stay narrow: a formatter, a typecheck, a test run
 * and `ls`-shaped reads. Nothing that installs, nothing that writes, nothing with a pipe.
 */
export const DEFAULT_RULES: readonly ApprovalRule[] = [
  { id: 'list', shows: 'ls <path>', startsWith: ['ls'], never: [';', '|', '>', '<', '&', '$('] },
  { id: 'print', shows: 'pwd', startsWith: ['pwd'], never: [';', '|', '>', '<', '&', '$('] },
  { id: 'typecheck', shows: 'pnpm typecheck', startsWith: ['pnpm', 'typecheck'], never: [';', '|', '>', '&&', '$('] },
  { id: 'tokens', shows: 'pnpm tokens:check', startsWith: ['pnpm', 'tokens:check'], never: [';', '|', '>', '&&', '$('] },
  { id: 'pages', shows: 'pnpm pages:check', startsWith: ['pnpm', 'pages:check'], never: [';', '|', '>', '&&', '$('] },
  { id: 'python-test', shows: 'python -m pytest', startsWith: ['python', '-m', 'pytest'], never: [';', '|', 'rm'] },
  { id: 'pytest', shows: 'pytest', startsWith: ['pytest'], never: [';', '|', 'rm'] },
  { id: 'ruff', shows: 'ruff check', startsWith: ['ruff', 'check'], never: [';', '|', 'rm'] },
  { id: 'node-version', shows: 'node --version', startsWith: ['node', '--version'], never: [';', '|'] },
];

/** The rule that lets this command run unattended, or null when a person has to say yes. */
export function ruleFor(command: string, rules: readonly ApprovalRule[]): ApprovalRule | null {
  const parts = segments(command);
  if (parts.length !== 1) return null;
  const words = parts[0]!;
  for (const rule of rules) {
    if (words.length < rule.startsWith.length) continue;
    const prefix = words.slice(0, rule.startsWith.length);
    if (prefix.some((word, index) => word !== rule.startsWith[index])) continue;
    if (rule.never.some((forbidden) => command.includes(forbidden))) continue;
    // A rule never covers a redirect or a substitution, whatever its own list says.
    if (/[`$()<>]/.test(command)) continue;
    return rule;
  }
  return null;
}
