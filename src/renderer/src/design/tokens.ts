/**
 * The design token registry.
 *
 * This file is the only place a colour, a type size, a spacing step, a radius or
 * a motion duration may be defined. `tokens.generated.css` is emitted from it by
 * scripts/emit-tokens.mjs, and a test fails if the emitted file and this registry
 * disagree, so the stylesheet cannot drift from the registry.
 *
 * Authority: `DESIGN.md` at the repository root governs colour, type, radii, spacing,
 * copy and the elevation model, and Part 6.0 of the spec records the four deltas that
 * replaced the earlier system. Density (row heights, the rail, the inspector) is
 * Part 6.4 and 6.6 and is not the document's to set: a tool holding nine video
 * tiles and a 1,693 row table cannot breathe like a landing page.
 *
 * There are two themes and they share one set of names. `colorTokens` is the dark palette, which
 * is the default; `lightValues` is the same token names inverted onto white. Neither is a coat of
 * paint over the other: the light theme carries its own text ramp and its own verdict hues,
 * because a green that reads on #1F1F1F reads at 1.7:1 on white.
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

/**
 * The surface ladder. Depth is a lighter surface and a hairline, never a shadow.
 *
 * A3: pure neutral grey, no warm tint anywhere. Every step is one value up from the one
 * below it, which is what keeps the ladder reading as depth rather than as five greys.
 */
export const surfaceTokens = {
  canvas: {
    value: '#070709',
    role: 'Window and page background, the dominant surface',
  },
  well: {
    value: '#050507',
    role: 'A recess, not a rung: an inset strip or code well inside a card, darker than the surface it sits in',
  },
  surface: {
    value: '#111114',
    role: 'Panels and rails, one notch above the canvas',
  },
  elevated: {
    value: '#15151A',
    role: 'Raised fill: focused row, popover, input',
  },
  card: {
    value: '#1E1E24',
    role: 'The top of the ladder: cards, keycaps, hovered rows',
  },
  hairline: {
    value: '#1C1C21',
    role: 'The universal one pixel border, 1px, always: about 7 % white over the canvas, as T3 Code and Vercel draw it, so a frame reads as an edge and never as a box',
  },
  'hairline-soft': {
    value: 'rgba(255, 255, 255, 0.06)',
    role: 'Fainter border on translucent overlays',
  },
  'hairline-strong': {
    value: 'rgba(255, 255, 255, 0.12)',
    role: 'Divider where a hairline reads too soft, and the focus ring at rest',
  },
} as const satisfies Record<string, ColorToken>;

/**
 * The text ramp, ink to stone. Nothing below stone is ever information.
 *
 * `mute` moved from #737373 to #8C8C8C: A3's muted grey reads at 3.5:1 on `card`, which is
 * below AA for a word, and the role says metadata a person reads. The neutral value is kept
 * and only the level is raised, so the ramp still reads as one family of greys.
 */
export const textTokens = {
  ink: {
    value: '#F5F5F7',
    role: 'Primary text and headings',
  },
  body: {
    value: '#BCBDC6',
    role: 'Default body and row text',
  },
  charcoal: {
    value: '#D6D7DE',
    role: 'Slightly brighter body where ink reads too soft',
  },
  mute: {
    value: '#87888F',
    role: 'Metadata, secondary captions, the floor for information',
  },
  ash: {
    value: '#636470',
    role: 'Disabled text only. Never information',
  },
  stone: {
    value: '#4B4C55',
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
  'on-accent': {
    value: '#070709',
    role: 'The label on a control filled with the neutral primary. It inverts with the theme, so a filled button is dark-on-light in the dark theme and light-on-dark in the light one',
  },
  void: {
    value: '#000000',
    role: 'The scrim under an overlay. Never a surface, never a label',
  },
} as const satisfies Record<string, ColorToken>;

/**
 * The neutral primary, which is what `accent` is now.
 *
 * Signal orange is retired. The one chrome emphasis is a neutral that sits at the top of the
 * text ramp, so a screen has exactly one strong thing on it and that thing is not a colour.
 * Focus and selection are the blue and live in their own group; a neutral here can never be
 * mistaken for a focus ring.
 */
export const accentTokens = {
  accent: {
    value: '#F5F5F7',
    role: 'The neutral primary: a filled primary action and the one strong chrome mark that is not selection',
  },
  'accent-hover': {
    value: '#E6E6EA',
    role: 'Hovered fill of a control filled with the neutral primary: 90 % of the way from the primary to the surface beneath it',
  },
  'accent-pressed': {
    value: '#D6D7DE',
    role: 'The pressed fill of a control filled with the neutral primary, one step past the hover rung in the same direction, so a press always reads as the button going in',
  },
  'accent-soft': {
    value: 'rgba(245, 245, 247, 0.10)',
    role: 'A neutral wash behind a hovered row. Never selection',
  },
} as const satisfies Record<string, ColorToken>;

/**
 * The interaction ladder: one rest, one hover and one press, for every interactive primitive.
 *
 * In the dark theme the ladder climbs a rung at each step and the light theme takes the mirrored
 * steps, because depth in a light theme is a slightly darker fill. The values are not chosen by eye:
 * two adjacent rungs have to differ by at least 3 on OKLCH's lightness axis, which is the smallest
 * step this product calls visible at a glance, and `tests/kit-gallery.test.tsx` measures that from
 * the computed styles of every primitive in both themes. The dark rungs measure 3.91 and 6.19; the
 * light ones 3.30 and 5.15.
 *
 * The border rungs step with the fill, in alpha rather than in a new hue: 0.12, then 0.20, then
 * 0.28. A border that did not move with the fill left a hovered control with the resting edge,
 * which is the state that reads as "nothing happened".
 */
export const interactionTokens = {
  'control-rest': {
    value: '#15151A',
    role: 'The resting fill of a neutral control: a button, a field, a row a person is not standing on',
  },
  'control-hover': {
    value: '#1C1C22',
    role: 'The fill of a neutral control under the pointer, one visible rung above its rest',
  },
  'control-pressed': {
    value: '#26262D',
    role: 'The fill of a neutral control while it is pressed, one visible rung above its hover',
  },
  'control-border': {
    value: 'rgba(255, 255, 255, 0.08)',
    role: 'The resting border of a neutral control, and the first rung of the edge ladder',
  },
  'control-border-hover': {
    value: 'rgba(255, 255, 255, 0.14)',
    role: 'The border of a neutral control under the pointer: the edge steps up with the fill',
  },
  'control-border-pressed': {
    value: 'rgba(255, 255, 255, 0.22)',
    role: 'The border of a neutral control while pressed, one rung above its hover',
  },
} as const satisfies Record<string, ColorToken>;

/**
 * The blue, which is the one hue the chrome is allowed and the only one.
 *
 * It has exactly four uses: a focus ring, the active tab, the selected chip, and the playhead.
 * Nothing else on chrome may read it — not a primary button, not a hover, not a label — and
 * `tests/colour-law.test.ts` reads every stylesheet in the renderer to hold that. It is the same
 * value in both themes because a focus ring is a non-text mark: what it has to do is stand off
 * the surface behind it at 3:1, and this blue does on all five rungs of both ladders.
 */
export const focusTokens = {
  focus: {
    value: '#3B82F6',
    role: 'A focus ring, the active tab, the selected chip and the playhead. The only four uses',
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
 * The joint plot's six-joint ramp, and the one tone its commands are drawn in.
 *
 * Six recorded joints on one axis need six separable lines, and this product's colour vocabulary
 * is already spoken for: green, amber and red are verdicts, blue is the focus ring and the
 * playhead. A green line would read as a judgement about a joint, so the ramp is neutral —
 * lightness only, the one dimension a reader can separate without relying on hue. The commands are
 * a single dimmer tone, dashed, rather than a seventh step of the ramp.
 */
export const plotTokens = {
  'plot-1': { value: '#FFFFFF', role: 'A joint line: the first step of the neutral plot ramp' },
  'plot-2': { value: '#C9C9C9', role: 'A joint line: the second step of the neutral plot ramp' },
  'plot-3': { value: '#A3A3A3', role: 'A joint line: the third step of the neutral plot ramp' },
  'plot-4': { value: '#838383', role: 'A joint line: the fourth step of the neutral plot ramp' },
  'plot-5': { value: '#666666', role: 'A joint line: the fifth step of the neutral plot ramp' },
  'plot-6': { value: '#4C4C4C', role: 'A joint line: the sixth step of the neutral plot ramp' },
  'plot-action': { value: '#5A5A5A', role: 'A commanded action under the recorded joint lines, dashed' },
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
  ...interactionTokens,
  ...focusTokens,
  ...semanticTokens,
  ...plotTokens,
  ...judgementToken,
} as const;

/** The themes the product ships. Dark is the default; light is the one the system can pick. */
export const THEME_NAMES = ['dark', 'light'] as const satisfies readonly string[];
export type ThemeName = (typeof THEME_NAMES)[number];
export type ColorTokenName = keyof typeof colorTokens;

/**
 * The light palette: the same names, inverted onto white.
 *
 * The ladder flips direction rather than shades, because depth in a light theme is a slightly
 * darker fill, so `card` — the top rung, the selected row — is the darkest thing here. The text
 * ramp is the dark ramp read backwards and one step at a time, and `accent` is the neutral primary
 * inverted, which is why a filled button is dark with a light label in this theme.
 *
 * The four verdict hues are not the dark ones lightened: amber at #FFC533 reads 1.5:1 on this
 * theme's `card` and would be a colour no one can read. Each is retuned to the darkest value that
 * still looks like its hue, and each is proved at AA against the darkest surface it can land on.
 *
 * The light theme's pressed primary was #1A1A1A until 3 December and that was backwards: rest
 * #0A0A0A, hover #262626 at 85 % black, and a press that *darkened* to #1A1A1A — between the two,
 * so the finger went back rather than further. Pressed is 75 % black, #404040, the same step past
 * the hover rung that the dark theme takes to white.
 */
export const lightValues = {
  canvas: '#FFFFFF',
  well: '#F6F6F6',
  surface: '#FAFAFA',
  elevated: '#F1F1F1',
  card: '#E9E9E9',
  hairline: '#EBEBEB',
  'hairline-soft': 'rgba(0, 0, 0, 0.08)',
  'hairline-strong': 'rgba(0, 0, 0, 0.16)',
  ink: '#0A0A0A',
  body: '#3F3F3F',
  charcoal: '#2E2E2E',
  mute: '#5C5C5C',
  ash: '#8A8A8A',
  stone: '#A6A6A6',
  'on-dark': '#FFFFFF',
  'on-dark-mute': 'rgba(255, 255, 255, 0.72)',
  'on-accent': '#FFFFFF',
  void: '#000000',
  accent: '#0A0A0A',
  'accent-hover': '#262626',
  'accent-pressed': '#404040',
  'accent-soft': 'rgba(0, 0, 0, 0.06)',
  'control-rest': '#FAFAFA',
  'control-hover': '#EFEFEF',
  'control-pressed': '#DEDEDE',
  'control-border': 'rgba(0, 0, 0, 0.12)',
  'control-border-hover': 'rgba(0, 0, 0, 0.20)',
  'control-border-pressed': 'rgba(0, 0, 0, 0.28)',
  focus: '#3B82F6',
  pass: '#15702F',
  warn: '#8A5A00',
  fail: '#B32020',
  info: '#1660C0',
  /**
   * The ramp inverted onto white, and kept inside 3:1 against the plot's `well` (#F6F6F6) at
   * every step: a one-pixel line is a graphical object, and the last step still has to be seen.
   */
  'plot-1': '#0A0A0A',
  'plot-2': '#2A2A2A',
  'plot-3': '#454545',
  'plot-4': '#606060',
  'plot-5': '#757575',
  'plot-6': '#8A8A8A',
  'plot-action': '#A0A0A0',
  judgement: '#0A0A0A',
} as const satisfies Record<ColorTokenName, string>;

/** The dark palette as plain values, so the two themes are read the same way. */
export const darkValues = Object.fromEntries(
  Object.entries(colorTokens).map(([name, token]) => [name, token.value]),
) as Record<ColorTokenName, string>;

/** Both themes, by name. One registry, two values per token. */
export const themeValues: Readonly<Record<ThemeName, Readonly<Record<ColorTokenName, string>>>> = {
  dark: darkValues,
  light: lightValues,
};

export type SemanticTokenName = keyof typeof semanticTokens;

/** Chrome is everything that is not a verdict or a piece of information. */
export const chromeTokens = {
  ...surfaceTokens,
  ...textTokens,
  ...accentTokens,
  ...interactionTokens,
  ...focusTokens,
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
    stack: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', system-ui, 'Segoe UI', 'Helvetica Neue', sans-serif",
    role: 'Interface: the system face, as Cursor sets it (K29); SF Pro on a Mac',
    licence: 'The operating system\'s own face; nothing is vendored',
  },
  mono: {
    stack: "ui-monospace, 'SF Mono', SFMono-Regular, Menlo, monospace",
    role: 'Code only: source, diffs, commands, verifier output (K29, as Cursor and Antigravity keep it)',
    licence: 'The operating system\'s own face; nothing is vendored',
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
  label: {
    size: 11,
    line: 14,
    role: 'Every section label and table header, and the keycap: the only uppercase in the product, at 0.04em, weight 500, muted',
    from: 'product',
  },
  micro: { size: 12, line: 16, role: 'Axis labels, units, and every piece of mono metadata', from: 'product' },
  caption: { size: 13, line: 18, role: 'Secondary text, lane labels, the event log: the dense reading of the body step', from: 'caption-sm' },
  body: { size: 14, line: 20, role: 'Default interface, rows, inputs, every ledger row: Antigravity\'s 14/20 (K29)', from: 'caption-md' },
  title: { size: 15, line: 22, role: 'Panel headers, the inspector object name: Cursor\'s transcript step (K29)', from: 'body-sm' },
  section: { size: 17, line: 22, role: 'Page and dialog headings: Cursor\'s xl step (K29)', from: 'body-md' },
  page: { size: 24, line: 32, role: 'Station titles and the page title: Antigravity\'s hero 24/32 (K29)', from: 'heading-md' },
  stat: { size: 28, line: 34, role: 'A rate, a count, the number a decision rests on: weight 600 (K29)', from: 'product' },
} as const satisfies Record<string, TypeToken>;

export const fontWeights = [400, 500, 600] as const;

/** Eight pixel base, with the document's tight steps for inline gaps. */
export const spaceScale = [2, 4, 8, 12, 16, 24, 32] as const;

/**
 * Four corner radii, and nothing else.
 *
 * 4 for a chip, a keycap and a small control; 6 for a button, an input and a menu item; 8 for a
 * menu, a tooltip and a toast; 12 for a card and a dialog. `full` is not a fifth radius: it is the
 * circle, and the gallery suite refuses it on anything that is not square, so a 9999 px corner
 * cannot become a way to draw a pill. The old `lg: 10` and `xl: 16` were two steps nobody chose —
 * a card and a dialog differed by 6 px for no reason a reader could name.
 */
export const radii = {
  xs: 4,
  sm: 6,
  md: 8,
  lg: 12,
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
  compact: 28,
  regular: 32,
  field: 32,
  compactBelow: 1440,
} as const;

export const motion = {
  hover: { duration: 120, easing: 'cubic-bezier(0.2, 0, 0, 1)', role: 'Hover, focus, colour change' },
  panel: { duration: 140, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', role: 'Panel split, open, close' },
  row: { duration: 90, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', role: 'List row enter, 12px rise, 20ms stagger capped at 5' },
  verdict: { duration: 220, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', role: 'Verdict commit' },
  menu: {
    duration: 150,
    out: 100,
    rise: 4,
    easing: 'cubic-bezier(0.2, 0, 0, 1)',
    role: 'A menu or a tooltip arriving: 150 ms fade and a 4 px rise. Leaving, a 100 ms fade and no rise',
  },
  transport: { duration: 0, easing: 'none', role: 'Chart redraw, playhead, scrub, transport. Never tweened' },
  shimmer: { duration: 1600, easing: 'linear', role: 'The light passing over "Working" while a run or the agent works; off for reduced motion' },
  beam: { duration: 2400, easing: 'linear', role: 'The beam travelling round the composer while a run checks or runs, after Magic UI Border Beam; off for reduced motion' },
} as const;

/**
 * The two frame rates the product paints at.
 *
 * `power` is the 30 fps resource mode: the renderer's painting is gated to this grid and every
 * duration in `motion` is rounded up onto it, because a transition that ends between two frames
 * spends paint on a frame nobody sees. The registry holds the rate, not the milliseconds, so the
 * emitted stylesheet and the status bar's reading come from one number.
 */
export const frameRates = {
  full: 60,
  power: 30,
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
