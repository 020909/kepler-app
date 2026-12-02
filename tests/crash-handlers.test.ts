// @vitest-environment node
/** Four events, four files, and the token in the message never reaches one. */
import { EventEmitter } from 'node:events';
import { mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { installCrashHandlers } from '../src/main/crash/install.ts';
import { RENDERER_MARKER, decideRendererNotice } from '../src/main/crash/recovery.ts';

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

  /**
   * A renderer death is the one of the four the application can answer, so the handler is the seam
   * where the three facts meet: the report in the folder, the marker the next boot reads, and the
   * web contents the boot has to reload. The boot's own decision is `decideRendererRecovery`; this
   * asserts that the death reaches it with everything it needs.
   */
  it('leaves a marker for the next boot and says which window lost its renderer', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'kepler-crash-renderer-'));
    const proc = new EventEmitter();
    const app = new EventEmitter();
    const marker = path.join(dir, RENDERER_MARKER);
    const gone: { readonly reason: string; readonly report: string; readonly contents: unknown }[] = [];
    installCrashHandlers({
      process: proc,
      app,
      dir,
      version: '0.9.0',
      commit: 'abc1234',
      rendererMarker: marker,
      onRendererGone: (details) => gone.push(details),
    });

    const contents = { id: 'the page that died' };
    app.emit('render-process-gone', {}, contents, { reason: 'killed' });

    const written = JSON.parse(readFileSync(marker, 'utf8')) as { reason: string; file: string; id: string };
    expect(written.reason).toBe('killed');
    expect(written.id).toBe(written.file.replace(/\.txt$/, ''));
    expect(readdirSync(dir)).toContain(written.file);
    expect(gone).toHaveLength(1);
    expect(gone[0]?.reason).toBe('killed');
    expect(gone[0]?.contents).toBe(contents);
    expect(gone[0]?.report).toBe(path.join(dir, written.file));

    const notice = decideRendererNotice(dir);
    expect(notice.sentence).toContain('reason: killed');
    expect(notice.report).toBe(path.join(dir, written.file));
    expect(decideRendererNotice(dir).sentence).toBe('');
  });
});
