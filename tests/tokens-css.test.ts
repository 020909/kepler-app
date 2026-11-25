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

  it('sets the light theme behind an attribute rather than a second stylesheet', () => {
    const css = emitTokensCss();
    expect(css).toContain(":root[data-theme='light']");
    expect(css).toContain('color-scheme: light');
    expect(css).toContain('color-scheme: dark');
  });

  it('raises row height to 28 at 1440 logical pixels', () => {
    const css = emitTokensCss();
    expect(css).toContain('--row-height: 24px');
    expect(css).toContain('@media (min-width: 1440px)');
    expect(css).toContain('--row-height: 28px');
  });
});
