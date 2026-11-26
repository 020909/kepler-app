/**
 * The run bar: a command a person pastes, and the argv Kepler actually runs.
 *
 * A terminal and a run button differ at exactly one point, and it is the composition. A shell
 * takes whatever is typed; a run button has to know that Hydra writes `task=pusht` and draccus
 * writes `--task pusht`, and it has to say which of the two it decided before the command runs.
 * That decision is a pure function here so the surface cannot hold one rule and the record
 * another.
 *
 * Nothing in this module runs anything. It tokenises a pasted line, decides the framework,
 * composes the argv, and refuses the parts it cannot compose in the words a person reads.
 */

/** The three shapes a pasted line can have, as far as composition is concerned. */
export type Framework = 'hydra' | 'draccus' | 'shell';

/** One setting a person asked to change, in the framework's own spelling. */
export interface Override {
  /** The key as written: `task`, `policy.type`, or `task` for `+task=pusht`. */
  readonly key: string;
  readonly value: string;
  /** Hydra's `+` (add) and `~` (delete) prefixes, kept so the composed line is what they meant. */
  readonly marker: '' | '+' | '~';
}

export interface ComposeResult {
  readonly argv: readonly string[];
  /** Null when the composition is complete; a sentence when something could not be composed. */
  readonly refusal: string | null;
}

/**
 * A pasted command line, split the way a shell would split it, without evaluating anything.
 *
 * Quotes and backslash escapes are honoured because a person's line has them — a path with a
 * space in it is the common case — and nothing else is: a `$VAR`, `|` or `&&` stays a literal
 * argument, because this composes a command rather than running a shell script, and pretending
 * otherwise would be an interpreter nobody asked for.
 */
export function splitCommandLine(line: string): string[] {
  const argv: string[] = [];
  let current = '';
  let started = false;
  let quote: '"' | "'" | null = null;

  for (let index = 0; index < line.length; index += 1) {
    const character = line[index]!;
    if (quote !== null) {
      if (character === quote) {
        quote = null;
        continue;
      }
      if (character === '\\' && quote === '"' && index + 1 < line.length) {
        index += 1;
        current += line[index]!;
        continue;
      }
      current += character;
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      started = true;
      continue;
    }
    if (character === '\\' && index + 1 < line.length) {
      index += 1;
      current += line[index]!;
      started = true;
      continue;
    }
    if (character === ' ' || character === '\t' || character === '\n') {
      if (started) {
        argv.push(current);
        current = '';
        started = false;
      }
      continue;
    }
    current += character;
    started = true;
  }
  if (started) argv.push(current);
  return argv;
}

/** A token that is a setting rather than an argument: `key=value`, `+key=value`, `~key`. */
function hydraToken(token: string): Override | null {
  const match = /^([+~]?)([A-Za-z_][\w.-]*)(?:=(.*))?$/.exec(token);
  if (match === null) return null;
  const [, marker, key, value] = match;
  if (marker === '' && value === undefined) return null;
  if (marker === '~' && value !== undefined) return null;
  return { key: key!, value: value ?? '', marker: (marker ?? '') as Override['marker'] };
}

/**
 * The framework a command line is written in.
 *
 * draccus is a `--flag` line and Hydra is a `key=value` line; a line with neither is a plain
 * command, and the run bar then has nothing to compose and says so rather than appending
 * settings the program would ignore. A line with both is Hydra, because a training script that
 * takes `--flag` arguments usually takes them *before* its Hydra overrides.
 */
export function frameworkOf(argv: readonly string[]): Framework {
  const tail = argv.slice(1);
  if (tail.some((token) => token.startsWith('--'))) {
    return tail.some((token) => hydraToken(token) !== null && !token.startsWith('--')) ? 'hydra' : 'draccus';
  }
  if (tail.some((token) => hydraToken(token) !== null)) return 'hydra';
  return 'shell';
}

/**
 * The settings a person typed, one per line.
 *
 * Both spellings are accepted on purpose: a person copying from a shell has `--flag value` and
 * a person copying from a Hydra run has `key=value`, and refusing one because the framework is
 * the other would be the surface arguing with the thing it is supposed to translate.
 */
export function parseOverrides(text: string): { overrides: Override[]; refusals: string[] } {
  const overrides: Override[] = [];
  const refusals: string[] = [];
  const lines = text.split('\n');

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!.trim();
    if (line === '') continue;
    const where = `line ${index + 1}`;

    if (line.startsWith('--')) {
      const [head, ...rest] = line.split(/\s+/);
      const equals = /^--([A-Za-z_][\w.-]*)=(.*)$/.exec(head!);
      if (equals !== null) {
        overrides.push({ key: equals[1]!, value: equals[2]!, marker: '' });
        continue;
      }
      const flag = /^--([A-Za-z_][\w.-]*)$/.exec(head!);
      if (flag === null) {
        refusals.push(`${where}: \`${line}\` is not a flag Kepler can compose`);
        continue;
      }
      overrides.push({ key: flag[1]!, value: rest.join(' '), marker: '' });
      continue;
    }

    const setting = hydraToken(line.replace(/\s+/g, ''));
    if (setting === null) {
      refusals.push(`${where}: \`${line}\` is neither \`key=value\` nor \`--flag value\``);
      continue;
    }
    overrides.push(setting);
  }

  return { overrides, refusals };
}

/**
 * The argv that runs, given the pasted command and the settings.
 *
 * The base is kept verbatim and in order — it is what the person pasted, and reordering it
 * would be the surface editing their command — and the settings are appended in the framework
 * the line is already written in. A plain command with settings is refused rather than silently
 * dropping them, because a run that ignored half of what a person asked for is worse than one
 * that did not start.
 */
export function composeArgv(base: readonly string[], overrides: readonly Override[], framework: Framework): ComposeResult {
  if (base.length === 0) {
    return { argv: [], refusal: 'nothing to run: paste the command first' };
  }
  if (overrides.length === 0) return { argv: [...base], refusal: null };

  if (framework === 'hydra') {
    const argv = [...base];
    for (const override of overrides) {
      if (override.marker === '~') {
        argv.push(`~${override.key}`);
        continue;
      }
      argv.push(`${override.marker}${override.key}=${override.value}`);
    }
    return { argv, refusal: null };
  }

  if (framework === 'draccus') {
    const argv = [...base];
    for (const override of overrides) {
      if (override.marker !== '') {
        return {
          argv: [],
          refusal: `\`${override.marker}${override.key}\` is Hydra's spelling, and this line is a draccus \`--flag\` command; nothing was composed`,
        };
      }
      argv.push(`--${override.key}`);
      if (override.value !== '') argv.push(override.value);
    }
    return { argv, refusal: null };
  }

  return {
    argv: [],
    refusal: 'this line carries neither a `key=value` nor a `--flag`, so there is no framework to compose the settings into; nothing was composed',
  };
}

/** The attempt's name, minted from the argv and the clock so two runs cannot collide by name. */
export function runId(argv: readonly string[], stamp: string): string {
  const command = argv[0] ?? 'run';
  const head = command.split('/').at(-1) ?? command;
  const clean = head.replace(/[^\w.-]/g, '');
  return `${clean === '' ? 'run' : clean}-${stamp}`;
}
