import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { emitTokensCss, unemittedReads } from '../src/renderer/src/design/emit.ts';
import { colorTokens } from '../src/renderer/src/design/tokens.ts';

const STYLESHEET = 'src/renderer/src/design/tokens.generated.css';

describe('the token stylesheet', () => {
  it('matches the registry, so the two cannot drift', async () => {
    const onDisk = await readFile(STYLESHEET, 'utf8');
    expect(onDisk).toBe(emitTokensCss());
  });

  it('declares every colour token in the registry', () => {
    const css = emitTokensCss();
    for (const name of Object.keys(colorTokens)) {
      expect(css).toContain(`--${name}:`);
    }
  });

  it('is one dark theme, with no attribute to switch it', () => {
    const css = emitTokensCss();
    expect(css).toContain('color-scheme: dark');
    expect(css).not.toContain('data-theme');
    expect(css).not.toContain('color-scheme: light');
  });

  it('carries no shadow, because depth is the surface ladder', () => {
    const css = emitTokensCss();
    expect(css).not.toContain('box-shadow');
    expect(css).not.toContain('drop-shadow');
  });

  it('raises row height to 32 at 1440 logical pixels', () => {
    const css = emitTokensCss();
    expect(css).toContain('--row-height: 30px');
    expect(css).toContain('@media (min-width: 1440px)');
    expect(css).toContain('--row-height: 32px');
  });
});

/**
 * A variable the registry does not emit is not a style: the browser drops the whole
 * declaration, so a pane keeps a border it never draws. This test exists because
 * that failure is invisible — the shell just looks calmer than the design says.
 *
 * It walks every stylesheet in the renderer rather than a list, because the list is
 * what let this through: `shell.css` and `app.css` were checked while eleven station
 * and drawer sheets read `var(--void)` and the five drawer scrims painted nothing.
 */
async function stylesheets(): Promise<{ path: string; text: string }[]> {
  const sheets: { path: string; text: string }[] = [];
  const root = 'src/renderer/src';
  for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.css')) continue;
    const file = path.posix.join(entry.parentPath ?? entry.path, entry.name);
    if (file.endsWith('tokens.generated.css')) continue;
    sheets.push({ path: file, text: await readFile(file, 'utf8') });
  }
  return sheets.sort((a, b) => a.path.localeCompare(b.path));
}

describe('every variable a stylesheet reads', () => {
  it('is one the registry emits, or one the sheet declares itself', async () => {
    expect(unemittedReads(await stylesheets())).toEqual([]);
  });

  it('catches a read nothing defines, which is the failure that shipped five unpainted scrims', () => {
    const missing = unemittedReads([
      { path: 'a.css', text: '.scrim { background: color-mix(in srgb, var(--void) 72%, transparent); }' },
    ]);
    expect(missing).toEqual([]);
    expect(unemittedReads([{ path: 'b.css', text: '.scrim { color: var(--not-a-token); }' }])).toEqual([
      'b.css: --not-a-token',
    ]);
  });

  it('lets a sheet define a variable of its own and read it back', () => {
    const sheets = [{ path: 'c.css', text: '.a { --local: 4px; padding: var(--local); }' }];
    expect(unemittedReads(sheets)).toEqual([]);
  });
});
