/**
 * Monaco, imported once, with the application's own theme and one worker.
 *
 * The worker is inlined as a blob. Electron loads the renderer from `file://`, and a worker
 * fetched from a file URL is refused by Chromium's origin rules; a blob is the one form that
 * works without a dev server. `index.html`'s policy names `blob:` for workers for exactly
 * this reason, and for nothing else.
 *
 * The theme is built from the token registry rather than from a second colour list, so an
 * editor cannot drift from the shell. It is defined once at import time: the registry is a
 * TypeScript module, not a stylesheet, so it is available before the first paint.
 */
import * as monaco from 'monaco-editor/editor/editor.api';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker&inline';
// The contributions a document editor needs, and the languages a config tree holds.
// Importing the package root would pull every Monarch grammar in Monaco, which is a 9.8 MB
// renderer chunk for grammars no Kepler project opens.
import 'monaco-editor/editor/contrib/find/browser/findController';
import 'monaco-editor/editor/contrib/bracketMatching/browser/bracketMatching';
import 'monaco-editor/editor/contrib/comment/browser/comment';
import 'monaco-editor/editor/contrib/clipboard/browser/clipboard';
import 'monaco-editor/editor/contrib/contextmenu/browser/contextmenu';
import 'monaco-editor/editor/contrib/folding/browser/folding';
import 'monaco-editor/editor/contrib/gotoError/browser/gotoError';
import 'monaco-editor/editor/contrib/hover/browser/hoverContribution';
import 'monaco-editor/editor/contrib/indentation/browser/indentation';
import 'monaco-editor/editor/contrib/linesOperations/browser/linesOperations';
import 'monaco-editor/editor/contrib/suggest/browser/suggestController';
import 'monaco-editor/editor/contrib/toggleTabFocusMode/browser/toggleTabFocusMode';
import 'monaco-editor/editor/contrib/wordHighlighter/browser/wordHighlighter';
import 'monaco-editor/editor/contrib/wordOperations/browser/wordOperations';
import 'monaco-editor/editor/standalone/browser/quickAccess/standaloneGotoLineQuickAccess';
import 'monaco-editor/languages/definitions/yaml/register';
import 'monaco-editor/languages/definitions/python/register';
import 'monaco-editor/languages/features/json/register';
import 'monaco-editor/languages/definitions/shell/register';
import 'monaco-editor/languages/definitions/xml/register';
import 'monaco-editor/languages/definitions/markdown/register';
import { colorTokens, fonts, lightValues, typeScale } from '../design/tokens';

const colour = (name: keyof typeof colorTokens): string => colorTokens[name].value;

(self as unknown as { MonacoEnvironment: unknown }).MonacoEnvironment = {
  getWorker: (): Worker => new EditorWorker(),
};

monaco.editor.defineTheme('kepler', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'comment', foreground: colour('ash').replace('#', '') },
    { token: 'keyword', foreground: colour('info').replace('#', '') },
    { token: 'string', foreground: colour('pass').replace('#', '') },
    { token: 'number', foreground: colour('warn').replace('#', '') },
    { token: 'type', foreground: colour('accent').replace('#', '') },
  ],
  colors: {
    'editor.background': colour('canvas'),
    'editor.foreground': colour('body'),
    'editorCursor.foreground': colour('ink'),
    'editor.lineHighlightBackground': colour('elevated'),
    'editorLineNumber.foreground': colour('ash'),
    'editorLineNumber.activeForeground': colour('mute'),
    'editor.selectionBackground': colour('accent-soft'),
    'editor.inactiveSelectionBackground': colour('accent-soft'),
    'editorIndentGuide.background1': colour('hairline'),
    'editorWidget.background': colour('card'),
    'editorWidget.border': colour('hairline-strong'),
    'editorSuggestWidget.background': colour('card'),
    'editorSuggestWidget.selectedBackground': colour('elevated'),
    'editorError.foreground': colour('fail'),
    'editorWarning.foreground': colour('warn'),
    'editorGutter.background': colour('canvas'),
    'scrollbarSlider.background': colour('hairline-strong'),
    'scrollbarSlider.hoverBackground': colour('hairline-strong'),
  },
});

/** The light theme's editor: the same rules over the light values, so the editor follows the shell. */
const light = (name: keyof typeof lightValues): string => lightValues[name];
monaco.editor.defineTheme('kepler-light', {
  base: 'vs',
  inherit: true,
  rules: [
    { token: 'comment', foreground: light('ash').replace('#', '') },
    { token: 'keyword', foreground: light('info').replace('#', '') },
    { token: 'string', foreground: light('pass').replace('#', '') },
    { token: 'number', foreground: light('warn').replace('#', '') },
    { token: 'type', foreground: light('accent').replace('#', '') },
  ],
  colors: {
    'editor.background': light('canvas'),
    'editor.foreground': light('body'),
    'editorCursor.foreground': light('ink'),
    'editor.lineHighlightBackground': light('elevated'),
    'editorLineNumber.foreground': light('ash'),
    'editorLineNumber.activeForeground': light('mute'),
    'editor.selectionBackground': '#0000001A',
    'editor.inactiveSelectionBackground': '#0000000F',
    'editorIndentGuide.background1': light('hairline'),
    'editorWidget.background': light('surface'),
    'editorWidget.border': light('hairline'),
    'editorSuggestWidget.background': light('surface'),
    'editorSuggestWidget.selectedBackground': light('elevated'),
    'editorError.foreground': light('fail'),
    'editorWarning.foreground': light('warn'),
    'editorGutter.background': light('canvas'),
    'scrollbarSlider.background': '#00000022',
    'scrollbarSlider.hoverBackground': '#00000033',
  },
});

/** Which editor theme the shell is in: the root's `data-theme`, else the operating system's. */
export function editorTheme(): 'kepler' | 'kepler-light' {
  if (typeof document === 'undefined') return 'kepler';
  const chosen = document.documentElement.getAttribute('data-theme');
  if (chosen === 'light') return 'kepler-light';
  if (chosen === 'dark') return 'kepler';
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'kepler-light' : 'kepler';
}

/** Keep every editor on the shell's theme as Settings or the operating system changes it. */
if (typeof document !== 'undefined' && typeof MutationObserver !== 'undefined') {
  const follow = (): void => monaco.editor.setTheme(editorTheme());
  new MutationObserver(follow).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  window.matchMedia?.('(prefers-color-scheme: light)').addEventListener?.('change', follow);
}

/** The language Monaco should parse a tab with, from its extension. */
export function languageOf(file: string): string {
  const name = file.toLowerCase();
  if (name.endsWith('.yaml') || name.endsWith('.yml')) return 'yaml';
  if (name.endsWith('.json')) return 'json';
  if (name.endsWith('.py')) return 'python';
  if (name.endsWith('.sh') || name.endsWith('.bash')) return 'shell';
  if (name.endsWith('.xml')) return 'xml';
  if (name.endsWith('.md')) return 'markdown';
  return 'plaintext';
}

/** The editor font, in the registry's mono size, so a tab is not the only surface at 13px. */
export const EDITOR_FONT_SIZE = typeScale.caption.size;
export const EDITOR_FONT_FAMILY = fonts.mono.stack;

export { monaco };
