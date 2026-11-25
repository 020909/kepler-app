import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { emitTokensCss } from '../src/renderer/src/design/emit.ts';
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

  it('raises row height to 28 at 1440 logical pixels', () => {
    const css = emitTokensCss();
    expect(css).toContain('--row-height: 24px');
    expect(css).toContain('@media (min-width: 1440px)');
    expect(css).toContain('--row-height: 28px');
  });
});
