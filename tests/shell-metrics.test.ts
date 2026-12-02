/**
 * The frame's measurements, held against the stylesheet that draws them.
 *
 * `design/metrics.ts` is the contract and `shell.css` is the implementation, so this is the test
 * that keeps one from drifting away from the other. It reads the stylesheet as text and compares
 * the numbers, because a layout is not computed by jsdom — the browser decides pixels, and what a
 * test can prove is that the two halves of the contract name the same pixels.
 *
 * The media queries are part of the contract too: `BREAKPOINTS` names three widths and the
 * stylesheet has to rearrange at each of them, or a window at 1180 is laid out by a rule nobody
 * wrote.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BREAKPOINTS,
  MIN_WINDOW,
  SHELL_METRICS,
  editorWidthOf,
  frameColumns,
  inspectorFits,
  railLabelsFit,
} from '../src/renderer/src/design/metrics.ts';

const shell = readFileSync(resolve(process.cwd(), 'src/renderer/src/shell.css'), 'utf8');
const tokens = readFileSync(resolve(process.cwd(), 'src/renderer/src/design/tokens.generated.css'), 'utf8');

describe('the shell metrics', () => {
  it('names the sidebar and inspector widths the stylesheet draws', () => {
    expect(shell).toContain(`--rail-width: ${SHELL_METRICS.railWidth}px;`);
    expect(shell).toContain(`--inspector-width: ${SHELL_METRICS.inspectorWidth}px;`);
    expect(SHELL_METRICS.railWidth).toBe(232);
    expect(SHELL_METRICS.inspectorWidth).toBe(320);
  });

  it('draws the 48 pixel top bar', () => {
    // The strip is the one horizontal rule above the canvas, and the only 48 in the frame.
    expect(shell).toMatch(/\.strip \{[^}]*height: 48px;/s);
    expect(SHELL_METRICS.topBarHeight).toBe(48);
  });

  it('rearranges at each breakpoint it names', () => {
    expect(shell).toContain(`@media (max-width: ${BREAKPOINTS.railCollapse}px)`);
    expect(shell).toContain(`@media (max-width: ${BREAKPOINTS.inspectorCollapse}px)`);
    // The rail collapses to the width the contract names, not to an arbitrary 48.
    expect(shell).toMatch(new RegExp(`--rail-width: ${SHELL_METRICS.railCollapsedWidth}px;`));
  });

  it('keeps the editor above its floor at the widths the product is used at', () => {
    for (const width of [MIN_WINDOW.width, 1440, 1920]) {
      expect(editorWidthOf(width, 'inspector'), `${width} with an inspector`).toBeGreaterThanOrEqual(SHELL_METRICS.editorMinWidth);
      expect(editorWidthOf(width, 'agent'), `${width} with the agent docked`).toBeGreaterThanOrEqual(SHELL_METRICS.editorMinWidth);
    }
    expect(inspectorFits(BREAKPOINTS.inspectorCollapse)).toBe(true);
    expect(inspectorFits(BREAKPOINTS.inspectorCollapse - 1)).toBe(false);
    expect(railLabelsFit(BREAKPOINTS.railCollapse)).toBe(true);
    expect(railLabelsFit(BREAKPOINTS.railCollapse - 1)).toBe(false);
  });

  it('gives the agent a column rather than a layer over the canvas', () => {
    expect(frameColumns('agent')).toBe(`232px minmax(0, 1fr) ${SHELL_METRICS.agentWidth}px`);
    expect(shell).toMatch(/\.shell\.shell-agent \.column \{[^}]*padding-right: 428px;/s);
    // 420 for the dock and the 8 pixel gutter it is separated by.
    expect(SHELL_METRICS.agentWidth + 8).toBe(428);
  });

  it('keeps the registry icon-strip tokens separate from the layout widths', () => {
    // The generated stylesheet's `--rail-width` is the glyph strip the tokens registry owns; the
    // frame's sidebar width is the shell's own variable. If these ever collide, one of the two
    // numbers silently wins and a station is drawn inside a 48 pixel column.
    expect(tokens).toContain('--rail-glyph: 16px;');
    expect(SHELL_METRICS.railWidth).not.toBe(48);
  });
});

describe('docs/shell.md', () => {
  const doc = readFileSync(resolve(process.cwd(), 'docs/shell.md'), 'utf8');

  it('cites a test in every section that states a rule', () => {
    const sections = doc.split(/\n## /).slice(1);
    expect(sections.length).toBeGreaterThan(5);
    for (const section of sections) {
      const title = section.split('\n')[0];
      if (title === 'What is not built') continue;
      expect(section, title).toMatch(/tests\/[a-z0-9-]+\.test\.tsx?/);
    }
  });

  it('cites only test files that exist', () => {
    const cited = [...new Set([...doc.matchAll(/tests\/[a-z0-9-]+\.test\.tsx?/g)].map((match) => match[0]))];
    expect(cited.length).toBeGreaterThan(4);
    for (const file of cited) expect(existsSync(resolve(process.cwd(), file)), file).toBe(true);
  });
});
