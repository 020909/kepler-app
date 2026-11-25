/**
 * The design token registry.
 *
 * This file is the only place a colour, a type size, a spacing step, a radius or
 * a motion duration may be defined. `tokens.generated.css` is emitted from it by
 * scripts/emit-tokens.mjs, and a test fails if the emitted file and this registry
 * disagree, so the stylesheet cannot drift from the registry.
 *
 * Spec: Part 6.2 (type), 6.3 (colour), 6.4 (space, elevation, density), 6.5 (motion).
 */

export type ThemeName = 'dark' | 'light';

export const THEMES: readonly ThemeName[] = ['dark', 'light'];

/** The default theme is dark. Light is the exception, not the baseline. */
export const DEFAULT_THEME: ThemeName = 'dark';

/** The attribute the shell reads to pick a theme, set on the document element. */
export const THEME_ATTRIBUTE = 'data-theme';

export interface ColorToken {
  readonly dark: string;
  readonly light: string;
  /** What the token is for, in the words of the spec. */
  readonly role: string;
  /**
   * True only for tokens a human judgement may use. A test asserts the shell
   * never references a human-only token outside a verdict surface.
   */
  readonly humanOnly?: boolean;
}

/**
 * Surfaces, lines and text. Lightness carries elevation; nothing here is
 * coloured decoratively.
 */
export const surfaceTokens = {
  'bg-app': {
    dark: '#0B0C0D',
    light: '#F7F8F9',
    role: 'Window',
  },
  'bg-canvas': {
    dark: '#101112',
    light: '#FFFFFF',
    role: 'Content plane behind tiles and lanes',
  },
  'bg-panel': {
    dark: '#161719',
    light: '#FFFFFF',
    role: 'Panels and rails',
  },
  'bg-raised': {
    dark: '#1C1E20',
    light: '#FAFAFB',
    role: 'The brief, popovers, the focused row',
  },
  'bg-hover': {
    dark: '#232528',
    light: '#F0F1F3',
    role: 'Hover, never selection',
  },
  'bg-active': {
    dark: '#2C2F33',
    light: '#E6E8EB',
    role: 'Selected row, pressed chip',
  },
  'line-subtle': {
    dark: '#1F2124',
    light: '#EEEFF1',
    role: 'Row dividers inside a list',
  },
  line: {
    dark: '#2A2D31',
    light: '#E3E5E8',
    role: 'Panel borders, 1px, always',
  },
  'line-strong': {
    dark: '#3A3E43',
    light: '#D0D3D8',
    role: 'Header rule, focus ring at rest',
  },
  fg: {
    dark: '#EDEEF0',
    light: '#14161A',
    role: 'Primary',
  },
  'fg-2': {
    dark: '#A8ADB4',
    light: '#52575F',
    role: 'Secondary',
  },
  'fg-3': {
    dark: '#858B93',
    light: '#6B7280',
    role: 'Tertiary labels, and the floor for text',
  },
  'fg-4': {
    dark: '#5C6169',
    light: '#9CA3AF',
    role: 'Disabled only, never information',
  },
} as const satisfies Record<string, ColorToken>;

/**
 * Verdict hues. Hue is a verdict and not an identity: these six are the only
 * colours in the product that mean something, and a domain of pass and fail
 * cannot spend them telling run three from run four.
 */
export const verdictTokens = {
  pass: {
    dark: '#3FB950',
    light: '#1A7F37',
    role: 'The check ran and the object passed',
  },
  fail: {
    dark: '#F85149',
    light: '#CF222E',
    role: 'The check ran and the object failed',
  },
  warn: {
    dark: '#D29922',
    light: '#9A6700',
    role: 'Inside a tolerance band, a decision is owed, or an input is degraded',
  },
  run: {
    dark: '#58A6FF',
    light: '#0969DA',
    role: 'In progress, and the current selection rule',
  },
  unknown: {
    dark: '#8B949E',
    light: '#6E7781',
    role: 'The check did not run, or no sample exists here. Full opacity, always',
  },
  verdict: {
    dark: '#A371F7',
    light: '#8250DF',
    role: 'A human judged something. Only humans get violet',
    humanOnly: true,
  },
} as const satisfies Record<string, ColorToken>;

export const colorTokens = { ...surfaceTokens, ...verdictTokens } as const;

export type ColorTokenName = keyof typeof colorTokens;
export type VerdictTokenName = keyof typeof verdictTokens;

/** The ten step categorical ramp for contexts that carry no verdict at all. */
export const categoricalRamp = [
  '#58A6FF',
  '#A371F7',
  '#39C5CF',
  '#DB6D28',
  '#BF4B8A',
  '#57AB5A',
  '#E3B341',
  '#6CB6FF',
  '#B083F0',
  '#F0883E',
] as const;

export const fonts = {
  interface: {
    stack: "'Inter', -apple-system, BlinkMacSystemFont, 'Helvetica Neue', sans-serif",
    role: 'Interface',
    licence: 'SIL Open Font License 1.1, shipped inside the application',
  },
  mono: {
    stack: "'JetBrains Mono', 'SF Mono', ui-monospace, monospace",
    role: 'Identifiers, hashes, log numbers, the teleprompter, the query line',
    licence: 'SIL Open Font License 1.1, shipped inside the application',
  },
} as const;

export interface TypeToken {
  /** Font size in pixels. */
  readonly size: number;
  /** Line height in pixels. */
  readonly line: number;
  readonly role: string;
}

export const typeScale = {
  micro: { size: 11, line: 16, role: 'Axis labels, units, table headers, uppercase at 0.02em' },
  caption: { size: 12, line: 18, role: 'Secondary text, lane labels, event log' },
  body: { size: 13, line: 20, role: 'Default interface, rows, inputs, every ledger row' },
  title: { size: 15, line: 22, role: "Panel headers, the inspector's object name" },
  section: { size: 17, line: 24, role: 'Page headings, minus 0.01em' },
  page: { size: 20, line: 28, role: 'Station titles' },
  stat: { size: 28, line: 36, role: 'A rate, a count, the number a decision rests on' },
  verdict: { size: 44, line: 48, role: 'One per screen, minus 0.02em' },
} as const satisfies Record<string, TypeToken>;

export const fontWeights = [400, 500, 600] as const;

/** Four pixel base. No component may introduce a value outside this scale. */
export const spaceScale = [2, 4, 6, 8, 12, 16, 20, 24, 32, 48] as const;

export const radii = {
  control: 4,
  panel: 6,
  overlay: 8,
} as const;

/** Row height is a density decision and never a type decision. */
export const density = {
  compact: 24,
  regular: 28,
  compactBelow: 1440,
} as const;

export const motion = {
  hover: { duration: 60, easing: 'cubic-bezier(0.2, 0, 0, 1)', role: 'Hover, focus, colour change' },
  panel: { duration: 140, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', role: 'Panel split, open, close' },
  row: { duration: 90, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', role: 'List row enter, 12px rise, 20ms stagger capped at 5' },
  verdict: { duration: 220, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', role: 'Verdict commit' },
  transport: { duration: 0, easing: 'none', role: 'Chart redraw, playhead, scrub, transport. Never tweened' },
} as const;

/** The shell's fixed regions, in pixels. */
export const shell = {
  railWidth: 48,
  railGlyph: 16,
  railPip: 3,
  stripHeight: 32,
  inspectorWidth: 360,
  border: 1, 
} as const;
