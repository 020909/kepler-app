/**
 * The kit's inventory: every primitive, and every state the gallery has to draw for it.
 *
 * One list, read by four things — the gallery that renders the states, `tests/kit.test.tsx` that
 * asserts them, the capture probe that proves the frame contains them, and this file itself as the
 * kit's own table of contents. A state added here and not drawn is a gallery that lies about the
 * kit, so the gallery is built from this array rather than beside it, and the test fails on a name
 * with no specimen.
 *
 * The state keys are the `data-kit-state` values a specimen carries. `hover`, `pressed` and
 * `focus` are pseudo-classes in a real window and attributes here: the kit styles
 * `.k-btn:hover, .k-btn[data-kit-state='hover']` in one declaration list, so the picture of a hover
 * state is the hover state rather than an imitation of it.
 */
export const KIT_COMPONENTS = [
  {
    name: 'button',
    title: 'Button',
    statement: 'One action. The primary is the neutral fill, the secondary is a hairline, the ghost is chrome only on hover.',
    states: [
      'default', 'primary', 'primary-hover', 'primary-pressed', 'ghost', 'danger', 'danger-hover',
      'danger-pressed', 'hover', 'pressed', 'focus', 'disabled', 'busy', 'small', 'large',
    ],
  },
  {
    name: 'icon-button',
    title: 'Icon button',
    statement: 'A glyph with a label nobody sees, so the label is required rather than optional.',
    states: ['default', 'hover', 'focus', 'pressed', 'disabled', 'small', 'large'],
  },
  {
    name: 'input',
    title: 'Input',
    statement: 'A field is one step taller than a row. Focus is the blue ring, invalid is the failure colour at the border.',
    states: ['default', 'filled', 'path', 'search', 'placeholder', 'focus', 'invalid', 'disabled', 'with-hint', 'hover', 'pressed'],
  },
  {
    name: 'select',
    title: 'Select',
    statement: 'The native control, styled — the platform keeps the list, the keyboard and the arrow.',
    states: ['default', 'focus', 'invalid', 'disabled', 'hover', 'pressed'],
  },
  {
    name: 'tabs',
    title: 'Tabs',
    statement: 'A view switcher. The selected tab is the current one, which is why it is the one allowed the blue.',
    states: ['segmented', 'strip', 'hover', 'pressed', 'focus', 'disabled'],
  },
  {
    name: 'sidebar-item',
    title: 'Sidebar item',
    statement: 'A place. The current one is raised and ruled, and a count rides on the right.',
    states: ['default', 'hover', 'pressed', 'current', 'focus', 'disabled'],
  },
  {
    name: 'tree-row',
    title: 'Tree row',
    statement: 'A row in a hierarchy: level, disclosure, selection. Indentation is the depth and nothing else is.',
    states: ['default', 'level-2', 'expanded', 'selected', 'hover', 'pressed', 'focus'],
  },
  {
    name: 'table',
    title: 'Table',
    statement: 'The dense reading. Numbers are mono, the header is micro, the selected row is the card fill.',
    states: ['default', 'sorted', 'selected', 'hover', 'pressed', 'empty', 'compact', 'row-actions'],
  },
  {
    name: 'panel',
    title: 'Panel',
    statement: 'A framed region with a head, a body and an optional foot. The head may carry its own actions.',
    states: ['default', 'with-actions', 'with-foot', 'collapsed', 'busy'],
  },
  {
    name: 'dock',
    title: 'Dock',
    statement: 'A panel pinned to an edge of the window: a head that stays, a body that scrolls.',
    states: ['right', 'bottom'],
  },
  {
    name: 'toolbar',
    title: 'Toolbar',
    statement: 'A strip of controls that act on the region under it. Groups are separated by a hairline.',
    states: ['default', 'with-separator', 'disabled'],
  },
  {
    name: 'menu',
    title: 'Menu',
    statement: 'A list of choices with a checked, a disabled and a destructive item, and a rule between groups.',
    states: ['default', 'hover', 'pressed', 'checked', 'disabled', 'separator', 'danger', 'closed', 'header'],
  },
  {
    name: 'tooltip',
    title: 'Tooltip',
    statement: 'The name of a thing, one line, above or below the anchor it belongs to.',
    states: ['above', 'below', 'wide'],
  },
  {
    name: 'dialog',
    title: 'Dialog',
    statement: 'A decision that blocks the window. One title, the sentence, the two actions, in that order.',
    states: ['default', 'confirm', 'danger', 'busy'],
  },
  {
    name: 'toast',
    title: 'Toast',
    statement: 'What just happened, with the verdict’s own colour on the dot and nothing else coloured.',
    states: ['info', 'pass', 'warn', 'fail', 'with-action', 'dismissed'],
  },
  {
    name: 'badge',
    title: 'Badge',
    statement: 'A short fact on a row. A verdict badge is the only place a verdict hue may appear at rest.',
    states: ['neutral', 'info', 'pass', 'warn', 'fail', 'soft', 'dot', 'count'],
  },
  {
    name: 'empty-state',
    title: 'Empty state',
    statement: 'A plane with nothing in it yet, which still has to say what would fill it and offer the way.',
    states: ['default', 'with-action', 'compact'],
  },
  {
    name: 'skeleton',
    title: 'Skeleton',
    statement: 'The shape of what is loading, in the shape it will arrive. It does not shimmer when motion is reduced.',
    states: ['text', 'block', 'circle', 'paragraph'],
  },
  {
    name: 'status-bar',
    title: 'Status bar',
    statement: 'The foot of the window: what is open, what is running, what the machine is doing.',
    states: ['default', 'with-verdict', 'busy'],
  },
  {
    name: 'split-pane',
    title: 'Split pane',
    statement: 'Two regions and a handle between them, and the handle is a control with a keyboard story.',
    states: ['horizontal', 'vertical', 'focus'],
  },
] as const;

/** The name of a primitive, taken from the inventory so there is no second list to drift. */
export type KitName = (typeof KIT_COMPONENTS)[number]['name'];

/** The state keys one primitive has to be drawn in. */
export function statesOf(name: KitName): readonly string[] {
  const found = KIT_COMPONENTS.find((component) => component.name === name);
  if (found === undefined) throw new Error(`the kit has no component named ${name}`);
  return found.states;
}
