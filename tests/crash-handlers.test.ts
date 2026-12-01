// @vitest-environment node
/** Four events, four files, and the token in the message never reaches one. */
import { EventEmitter } from 'node:events';
import { mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { installCrashHandlers } from '../src/main/crash/install.ts';

describe('the crash handlers', () => {
  it('write a redacted file for main, renderer and worker events', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'kepler-crash-'));
    const proc = new EventEmitter();
    const app = new EventEmitter();
    let exits = 0;
    installCrashHandlers({ process: proc, app, dir, version: '0.9.0', commit: 'abc1234', logTail: () => ['boot', 'key sk-abcdefghijklmnop'], exit: () => { exits += 1; } });

    proc.emit('uncaughtException', new Error('boom sk-abcdefghijklmnop'));
    proc.emit('unhandledRejection', new Error('rejected'));
    app.emit('render-process-gone', {}, {}, { reason: 'crashed' });
    app.emit('child-process-gone', {}, { type: 'Utility', reason: 'killed' });

    const files = readdirSync(dir);
    expect(files).toHaveLength(4);
    for (const file of files) expect(statSync(path.join(dir, file)).mode & 0o777).toBe(0o600);
    const text = files.map((file) => readFileSync(path.join(dir, file), 'utf8')).join('\n');
    expect(text).toContain('kind main');
    expect(text).toContain('kind renderer');
    expect(text).toContain('kind worker');
    expect(text).not.toContain('sk-abcdefghijklmnop');
    expect(exits).toBe(1);
  });
});
