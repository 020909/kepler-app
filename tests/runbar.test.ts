/**
 * The run bar's composition, held as arithmetic.
 *
 * The acceptance for this slice is one sentence — a pasted `lerobot-train` line runs, and both
 * the command and the exit code are recorded — so the line that sentence names is a literal in
 * this file, composed the way the surface composes it.
 */
import { describe, expect, it } from 'vitest';
import { composeArgv, frameworkOf, parseOverrides, runId, splitCommandLine } from '../src/shared/runbar.ts';

describe('splitCommandLine', () => {
  it('splits a pasted line the way a shell would, keeping quoted paths whole', () => {
    const argv = splitCommandLine(`python '/Volumes/My Lab/train.py' --out "/tmp/a b"`);
    expect(argv).toEqual(['python', '/Volumes/My Lab/train.py', '--out', '/tmp/a b']);
  });

  it('collapses runs of spaces and drops a trailing one', () => {
    expect(splitCommandLine('  lerobot-train   --steps 10  ')).toEqual(['lerobot-train', '--steps', '10']);
  });

  it('keeps a shell operator as a literal argument rather than interpreting it', () => {
    expect(splitCommandLine('echo a | b')).toEqual(['echo', 'a', '|', 'b']);
    expect(splitCommandLine('echo $HOME')).toEqual(['echo', '$HOME']);
  });

  it('is empty for an empty line', () => {
    expect(splitCommandLine('   ')).toEqual([]);
  });
});

describe('frameworkOf', () => {
  it('reads a Hydra line from its key=value overrides', () => {
    expect(frameworkOf(splitCommandLine('python train.py task=pusht seed=1000'))).toBe('hydra');
  });

  it('reads a draccus line from its --flag arguments', () => {
    expect(frameworkOf(splitCommandLine('python train.py --steps 100 --seed 1'))).toBe('draccus');
  });

  it('reads a Hydra line that also carries a --flag before its overrides', () => {
    expect(frameworkOf(splitCommandLine('lerobot-train --policy.type diffusion steps=20000'))).toBe('hydra');
  });

  it('calls a line with neither a plain command', () => {
    expect(frameworkOf(splitCommandLine('lerobot-train'))).toBe('shell');
  });
});

describe('parseOverrides', () => {
  it('reads key=value lines, and keeps Hydra add and delete markers', () => {
    const { overrides, refusals } = parseOverrides('task=pusht\n+env.light=true\n~env.heavy');
    expect(refusals).toEqual([]);
    expect(overrides).toEqual([
      { key: 'task', value: 'pusht', marker: '' },
      { key: 'env.light', value: 'true', marker: '+' },
      { key: 'env.heavy', value: '', marker: '~' },
    ]);
  });

  it('reads --flag value and --flag=value', () => {
    const { overrides } = parseOverrides('--steps 100\n--seed=7\n--resume');
    expect(overrides).toEqual([
      { key: 'steps', value: '100', marker: '' },
      { key: 'seed', value: '7', marker: '' },
      { key: 'resume', value: '', marker: '' },
    ]);
  });

  it('refuses a line it cannot compose, and says which one', () => {
    const { overrides, refusals } = parseOverrides('task=pusht\njust some words\n');
    expect(overrides).toHaveLength(1);
    expect(refusals).toEqual(['line 2: `just some words` is neither `key=value` nor `--flag value`']);
  });
});

describe('composeArgv', () => {
  it('composes a Hydra line by appending the settings as overrides', () => {
    const base = splitCommandLine('python train.py task=pusht');
    const { overrides } = parseOverrides('seed=1000\npolicy.lr=0.0001');
    const composed = composeArgv(base, overrides, frameworkOf(base));

    expect(composed.refusal).toBeNull();
    expect(composed.argv).toEqual(['python', 'train.py', 'task=pusht', 'seed=1000', 'policy.lr=0.0001']);
    expect(composed.argv.slice(0, base.length)).toEqual(base);
  });

  it('composes the pasted lerobot-train line the way draccus spells it', () => {
    /** `lerobot-train` is a draccus CLI: `--policy.type` is a flag, so its settings are flags too. */
    const base = splitCommandLine('lerobot-train --policy.type diffusion');
    const { overrides } = parseOverrides('steps=20000\ndataset.repo_id=lerobot/pusht');
    const composed = composeArgv(base, overrides, frameworkOf(base));

    expect(frameworkOf(base)).toBe('draccus');
    expect(composed.refusal).toBeNull();
    expect(composed.argv).toEqual([
      'lerobot-train',
      '--policy.type',
      'diffusion',
      '--steps',
      '20000',
      '--dataset.repo_id',
      'lerobot/pusht',
    ]);
  });

  it('composes a draccus line with one flag and one value per setting', () => {
    const base = splitCommandLine('python train.py');
    const { overrides } = parseOverrides('--steps 20000\n--resume');
    const composed = composeArgv(base, overrides, 'draccus');
    expect(composed.argv).toEqual(['python', 'train.py', '--steps', '20000', '--resume']);
  });

  it('refuses settings on a plain command rather than dropping them', () => {
    const composed = composeArgv(splitCommandLine('lerobot-train'), [{ key: 'steps', value: '1', marker: '' }], 'shell');
    expect(composed.argv).toEqual([]);
    expect(composed.refusal).toMatch(/no framework to compose/);
  });

  it("refuses Hydra's + marker on a draccus line, because it is a different language", () => {
    const composed = composeArgv(splitCommandLine('python train.py'), [{ key: 'env', value: '1', marker: '+' }], 'draccus');
    expect(composed.argv).toEqual([]);
    expect(composed.refusal).toMatch(/Hydra's spelling/);
  });

  it('passes the base through untouched when nothing is composed', () => {
    expect(composeArgv(['lerobot-train'], [], 'shell')).toEqual({ argv: ['lerobot-train'], refusal: null });
  });

  it('refuses an empty command', () => {
    expect(composeArgv([], [], 'shell').refusal).toMatch(/paste the command first/);
  });
});

describe('runId', () => {
  it('names the attempt after the executable and the moment', () => {
    expect(runId(['/usr/local/bin/lerobot-train', 'x=1'], 'abc')).toBe('lerobot-train-abc');
  });

  it('falls back to a name a record can hold when the executable is strange', () => {
    expect(runId(['./!!'], 'abc')).toBe('run-abc');
  });
});
