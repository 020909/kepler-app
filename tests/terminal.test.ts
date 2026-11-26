/**
 * The pty host's record, held without a native module and without a real shell.
 *
 * Every assertion here is about the book: the row exists before the shell does, the tail is a
 * tail, the line a person submitted is kept with the session, and a shell that could not start
 * still leaves a row saying why. What a real pty does belongs to the capture, where a shell is
 * actually opened.
 */
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { TerminalHost, type PtyLike } from '../src/main/terminal/index.ts';
import { TERMINAL_TAIL_LINES, tailOf } from '../src/shared/terminal.ts';

class FakePty implements PtyLike {
  readonly pid = 4242;
  data: ((data: string) => void) | null = null;
  exit: ((event: { exitCode: number }) => void) | null = null;
  readonly written: string[] = [];
  readonly sizes: [number, number][] = [];
  killed = false;

  onData(listener: (data: string) => void): void {
    this.data = listener;
  }

  onExit(listener: (event: { exitCode: number }) => void): void {
    this.exit = listener;
  }

  write(data: string): void {
    this.written.push(data);
  }

  resize(cols: number, rows: number): void {
    this.sizes.push([cols, rows]);
  }

  kill(): void {
    this.killed = true;
  }

  emit(data: string): void {
    this.data?.(data);
  }

  finish(exitCode: number): void {
    this.exit?.({ exitCode });
  }
}

const folders: string[] = [];

async function folder(): Promise<string> {
  const made = await mkdtemp(path.join(os.tmpdir(), 'kepler-terminal-'));
  folders.push(made);
  return made;
}

function host(file: string, spawn: () => PtyLike): TerminalHost {
  return new TerminalHost({ file: path.join(path.dirname(file), 'terminal.db'), spawn, shell: '/bin/sh' });
}

afterEach(async () => {
  for (const made of folders.splice(0)) await rm(made, { recursive: true, force: true });
});

describe('tailOf', () => {
  it('keeps the last lines and nothing before them', () => {
    const text = Array.from({ length: 300 }, (_, index) => `line ${index}`).join('\n');
    const tail = tailOf(text, 200).split('\n');
    expect(tail).toHaveLength(200);
    expect(tail.at(-1)).toBe('line 299');
    expect(tail[0]).toBe('line 100');
  });

  it('leaves a short text alone', () => {
    expect(tailOf('one\ntwo', 200)).toBe('one\ntwo');
  });
});

describe('the terminal book', () => {
  it('writes the row before the shell exists, then says the shell is running', async () => {
    const root = await folder();
    const created: FakePty[] = [];
    const book = host(path.join(root, 'kepler.db'), () => {
      const pty = new FakePty();
      created.push(pty);
      return pty;
    });

    const session = await book.open({ root, iteration: '#412', cols: 120, rows: 30 });

    expect(created).toHaveLength(1);
    expect(session.state).toBe('running');
    expect(session.iteration).toBe('#412');
    /** The book keeps the resolved folder: macOS `/var` is a symlink to `/private/var`. */
    expect(session.cwd).toBe(await realpath(root));
    expect(session.argv).toEqual(['/bin/sh', '-l']);
    expect(session.startedAt).not.toBeNull();
    expect(session.exitCode).toBeNull();
    expect(book.read(session.id).id).toBe(session.id);
  });

  it('keeps the tail of the output and how the shell ended', async () => {
    const root = await folder();
    let pty: FakePty | null = null;
    const book = host(path.join(root, 'kepler.db'), () => (pty = new FakePty()));

    const session = await book.open({ root, iteration: null, cols: 80, rows: 24 });
    for (let line = 0; line < 300; line += 1) pty?.emit(`line ${line}\r\n`);
    pty?.finish(7);

    const read = book.read(session.id);
    expect(read.state).toBe('exited');
    expect(read.exitCode).toBe(7);
    expect(read.endedAt).not.toBeNull();
    const kept = read.output.split('\n');
    expect(kept.length).toBeLessThanOrEqual(TERMINAL_TAIL_LINES + 1);
    expect(read.output).toContain('line 299');
    expect(read.output.split('\n')).toHaveLength(TERMINAL_TAIL_LINES);
    expect(read.output).not.toContain('line 99\r');
  });

  it('keeps the line a person submitted, and nothing for an empty one', async () => {
    const root = await folder();
    const book = host(path.join(root, 'kepler.db'), () => new FakePty());
    const session = await book.open({ root, iteration: '#9', cols: 80, rows: 24 });

    expect(book.command(session.id, '  ').commands).toEqual([]);
    const written = book.command(session.id, 'python sim/train.py --steps 100');
    expect(written.commands).toEqual(['python sim/train.py --steps 100']);
    expect(book.command(session.id, 'ls').commands).toEqual(['python sim/train.py --steps 100', 'ls']);
  });

  it('streams output and forwards keys to the shell', async () => {
    const root = await folder();
    const seen: string[] = [];
    let pty: FakePty | null = null;
    const book = new TerminalHost({
      file: path.join(root, 'terminal.db'),
      spawn: () => (pty = new FakePty()),
      shell: '/bin/sh',
      onOutput: (id, data) => seen.push(`${id}:${data}`),
    });

    const session = await book.open({ root, iteration: null, cols: 80, rows: 24 });
    pty?.emit('hello');
    book.write(session.id, 'x');
    book.resize(session.id, 100, 40);

    expect(seen[0]).toBe(`${session.id}:hello`);
    expect(pty?.written).toEqual(['x']);
    expect(pty?.sizes).toEqual([[100, 40]]);
  });

  it('closes a running shell and records the end', async () => {
    const root = await folder();
    let pty: FakePty | null = null;
    const book = host(path.join(root, 'kepler.db'), () => (pty = new FakePty()));
    const session = await book.open({ root, iteration: null, cols: 80, rows: 24 });

    const closed = book.close(session.id);
    expect(pty?.killed).toBe(true);
    expect(closed.state).toBe('exited');
    expect(closed.endedAt).not.toBeNull();
  });

  it('refuses a folder that is not a folder, and says why', async () => {
    const root = await folder();
    const book = host(path.join(root, 'kepler.db'), () => new FakePty());
    await expect(book.open({ root: path.join(root, 'nowhere'), iteration: null, cols: 80, rows: 24 })).rejects.toThrow(
      /not a folder/,
    );
  });

  it('leaves a row behind when the shell cannot start', async () => {
    const root = await folder();
    const book = new TerminalHost({
      file: path.join(root, 'terminal.db'),
      spawn: () => {
        throw new Error('posix_spawnp failed');
      },
      shell: '/bin/sh',
    });

    const session = await book.open({ root, iteration: '#1', cols: 80, rows: 24 });
    expect(session.state).toBe('unknown');
    expect(session.note).toContain('posix_spawnp failed');
    expect(book.list()).toHaveLength(1);
  });
});
