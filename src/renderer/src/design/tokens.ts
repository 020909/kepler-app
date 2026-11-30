/**
 * The design token registry.
 *
 * This file is the only place a colour, a type size, a spacing step, a radius or
 * a motion duration may be defined. `tokens.generated.css` is emitted from it by
 * scripts/emit-tokens.mjs, and a test fails if the emitted file and this registry
 * disagree, so the stylesheet cannot drift from the registry.
 *
 * Authority: `handoffs/DESIGN-raycast.md` governs colour, type, radii, spacing and
 * the elevation model, and Part 6.0 of the spec records the four deltas that
 * replaced the earlier system. Density (row heights, the rail, the inspector) is
 * Part 6.4 and 6.6 and is not the document's to set: a tool holding nine video
 * tiles and a 1,693 row table cannot breathe like a landing page.
 *
 * There is one theme. Not a light one that is off by default: none.
 */

export type ColorToken = {
  readonly value: string;
  /** What the token is for, in the words of the design document. */
  readonly role: string;
  /**
   * True only for the mark that means a person judged something. A test asserts
   * this is the only token in the registry that carries it.
   */
  readonly human?: boolean;
};

/** The surface ladder. Depth is a lighter surface and a hairline, never a shadow. */
export const surfaceTokens = {
  canvas: {
    value: '#07080A',
    role: 'Window and page background, the dominant surface',
  },
  well: {
    value: '#0A0B0C',
    role: 'A recess, not a rung: an inset strip or code well inside a card, darker than the surface it sits in',
  },
  surface: {
    value: '#0D0D0D',
    role: 'Panels and rails, one notch above the canvas',
  },
  elevated: {
    value: '#101111',
    role: 'Raised fill: focused row, popover, input',
  },
  card: {
    value: '#121212',
    role: 'The top of the ladder: cards, keycaps, hovered rows',
  },
  hairline: {
    value: '#242728',
    role: 'The universal one pixel border, 1px, always',
  },
  'hairline-soft': {
    value: 'rgba(255, 255, 255, 0.08)',
    role: 'Fainter border on translucent overlays',
  },
  'hairline-strong': {
    value: 'rgba(255, 255, 255, 0.16)',
    role: 'Divider where a hairline reads too soft, and the focus ring at rest',
  },
} as const satisfies Record<string, ColorToken>;

/** The text ramp, ink to stone. Nothing below stone is ever information. */
export const textTokens = {
  ink: {
    value: '#F4F4F6',
    role: 'Primary text and headings',
  },
  body: {
    value: '#CDCDCD',
    role: 'Default body and row text',
  },
  charcoal: {
    value: '#D3D3D4',
    role: 'Slightly brighter body where ink reads too soft',
  },
  mute: {
    value: '#9C9C9D',
    role: 'Metadata, secondary captions, the floor for information',
  },
  ash: {
    value: '#6A6B6C',
    role: 'Disabled text only. Never information',
  },
  stone: {
    value: '#434345',
    role: 'Least emphasis caption and disabled icon. Never information',
  },
  'on-dark': {
    value: '#FFFFFF',
    role: 'Interactive primary text: a button label, a focused tab',
  },
  'on-dark-mute': {
    value: 'rgba(255, 255, 255, 0.72)',
    role: 'Translucent secondary text on dark',
  },
  void: {
    value: '#000000',
    role: 'The scrim under an overlay, and the ink on a filled accent. Never a surface',
  },
} as const satisfies Record<string, ColorToken>;

/**
 * The one chrome accent. IBM Blue marks what is active or selected, and it is
 * never a button fill and never body text.
 */
export const accentTokens = {
  'brand-blue': {
    value: '#0F62FE',
    role: 'Active rail icon, focus ring and selected state. Nothing else on chrome',
  },
  'brand-blue-pressed': {
    value: '#0353E9',
    role: 'Pressed state of a selected control',
  },
  'brand-blue-soft': {
    value: 'rgba(15, 98, 254, 0.12)',
    role: 'Tint behind a selected row',
  },
} as const satisfies Record<string, ColorToken>;

/**
 * Four semantic hues, and they never appear on chrome. Green, amber and red are
 * verdicts; blue is information. A test fails the build if a chrome token is one
 * of these values, so a green cannot creep into the rail.
 */
export const semanticTokens = {
  pass: {
    value: '#59D499',
    role: 'The check ran and the object passed',
  },
  warn: {
    value: '#FFC533',
    role: 'Inside a tolerance band, a decision is owed, or an input is degraded',
  },
  fail: {
    value: '#FF6161',
    role: 'The check ran and the object failed',
  },
  info: {
    value: '#57C1FF',
    role: 'Information, and work in progress',
  },
} as const satisfies Record<string, ColorToken>;

/**
 * The one addition to the design document, because the product cannot ship
 * without it: a mark for the act of a person judging something. It is achromatic
 * so it can never be read as a verdict, and it is drawn as a 4 pixel hollow ring.
 */
export const judgementToken = {
  judgement: {
    value: '#FFFFFF',
    role: 'A human judged something. A 4 pixel hollow ring in on-dark, and the only human mark',
    human: true,
  },
} as const satisfies Record<string, ColorToken>;

export const colorTokens = {
  ...surfaceTokens,
  ...textTokens,
  ...accentTokens,
  ...semanticTokens,
  ...judgementToken,
} as const;

export type ColorTokenName = keyof typeof colorTokens;
export type SemanticTokenName = keyof typeof semanticTokens;

/** Chrome is everything that is not a verdict or a piece of information. */
export const chromeTokens = {
  ...surfaceTokens,
  ...textTokens,
  ...accentTokens,
  ...judgementToken,
} as const;

/** The mark for a human judgement, in the only shape it may take. */
export const judgementMark = {
  ringWidth: 4,
  shape: 'ring',
  token: 'judgement',
} as const;

export const fonts = {
  interface: {
    stack: "'Geist', 'Geist Sans', -apple-system, BlinkMacSystemFont, 'Helvetica Neue', sans-serif",
    role: 'Interface',
    licence: 'SIL Open Font License 1.1, vendored in the application',
  },
  mono: {
    stack: "'Geist Mono', ui-monospace, 'SF Mono', monospace",
    role: 'Identifiers, hashes, log numbers, the teleprompter, the query line, every data surface',
    licence: 'SIL Open Font License 1.1, vendored in the application',
  },
} as const;

export interface TypeToken {
  /** Font size in pixels. */
  readonly size: number;
  /** Line height in pixels. */
  readonly line: number;
  readonly role: string;
  /** The design document's step this sits on. */
  readonly from: string;
}

/**
 * The document's scale, compressed to the sizes a tool needs. Marketing steps
 * (56 and 64) are not here; 11 is the product's own, for axis labels, because the
 * document has nothing below 12.
 */
export const typeScale = {
  micro: { size: 11, line: 16, role: 'Axis labels, units, table headers, uppercase at 0.02em', from: 'product' },
  caption: { size: 12, line: 18, role: 'Secondary text, lane labels, the event log', from: 'caption-sm' },
  body: { size: 13, line: 20, role: 'Default interface, rows, inputs, every ledger row', from: 'caption-md' },
  title: { size: 14, line: 22, role: 'Panel headers, the inspector object name', from: 'body-sm' },
  section: { size: 16, line: 24, role: 'Page headings, minus 0.01em', from: 'body-md' },
  page: { size: 20, line: 28, role: 'Station titles', from: 'heading-md' },
  stat: { size: 28, line: 36, role: 'A rate, a count, the number a decision rests on', from: 'product' },
  verdict: { size: 44, line: 48, role: 'One per screen', from: 'product' },
  display: { size: 64, line: 64, role: 'The number a decision rests on, once per surface', from: 'product' },
} as const satisfies Record<string, TypeToken>;

export const fontWeights = [400, 500, 600] as const;

/** Eight pixel base, with the document's tight steps for inline gaps. */
export const spaceScale = [2, 4, 8, 12, 16, 24, 32] as const;

export const radii = {
  xs: 4,
  sm: 6,
  md: 8,
  lg: 10,
  xl: 16,
  full: 9999,
} as const;

/**
 * Row height is a density decision and never a type decision.
 *
 * `field` is the one control that is not a row: the loop's sentence is the only thing a person has
 * to do on the first screen, and at a row's 24 pixels it read as a filter above a table rather than
 * as the thing to type into. A field is a different object from a row and it is one step taller.
 */
export const density = {
  compact: 24,
  regular: 28,
  field: 32,
  compactBelow: 1440,
} as const;

export const motion = {
  hover: { duration: 60, easing: 'cubic-bezier(0.2, 0, 0, 1)', role: 'Hover, focus, colour change' },
  panel: { duration: 140, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', role: 'Panel split, open, close' },
  row: { duration: 90, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', role: 'List row enter, 12px rise, 20ms stagger capped at 5' },
  verdict: { duration: 220, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', role: 'Verdict commit' },
  transport: { duration: 0, easing: 'none', role: 'Chart redraw, playhead, scrub, transport. Never tweened' },
} as const;

/** The shell's fixed regions, in pixels. Part 6.6, not the design document. */
export const shell = {
  railWidth: 48,
  railGlyph: 16,
  railPip: 3,
  stripHeight: 32,
  inspectorWidth: 360,
  border: 1,
} as const;

/** There is no elevation token, because there is no shadow. */
export const elevation = {
  model: 'surface-ladder',
  levels: ['canvas', 'surface', 'elevated', 'card'],
} as const;
