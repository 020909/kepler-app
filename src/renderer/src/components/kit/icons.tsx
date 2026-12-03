import type { JSX } from 'react';

/**
 * The kit's icon set: Lucide, ISC, vendored as paths.
 *
 * The product had two vocabularies for the same thing — `⟳`, `✕`, `⚙`, `▾`, `▸`, `✓` typed as
 * characters in the components, and whatever a station reached for — so the same "close" was a
 * glyph in one drawer and a letter in the next, at two stroke weights and three optical sizes.
 * Lucide is the one set that draws all of them on one grid at one stroke, and it is ISC: reusable,
 * with the licence recorded in `docs/licenses.md` and the source named beside it.
 *
 * Two limits, and they are the rules this file exists to keep:
 *
 * - **Only the icons the kit draws are here.** Nine paths, not a package: a dependency would ship
 *   a thousand icons and a resolver for one tree, and every one of them would be a name nobody
 *   reviewed. A new icon is added as a path, at the same viewBox, and the gallery suite walks every
 *   rendered icon against this list rather than trusting a name.
 * - **One stroke, 1.5 px, on a 16 / 20 px grid.** The stroke is written once here and the test reads
 *   it off the computed style of every icon in the gallery, because a second `strokeWidth` is how a
 *   set stops looking like a set. The `path` is the weight's, and the viewBox is Lucide's own 24.
 */
export const ICON_NAMES = [
  'refresh',
  'close',
  'settings',
  'folder',
  'file',
  'search',
  'caret-right',
  'caret-down',
  'check',
] as const;

export type IconName = (typeof ICON_NAMES)[number];

/** The grid an icon may be drawn at. Nothing else appears at another size. */
export const ICON_SIZES = [16, 20] as const;
export type IconSize = (typeof ICON_SIZES)[number];

/** Every path is Lucide's, at its 24 unit box: `stroke-linecap` and `linejoin` round, fill none. */
const PATHS: Readonly<Record<IconName, JSX.Element>> = {
  refresh: (
    <>
      <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
      <path d="M21 3v5h-5" />
      <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
      <path d="M8 16H3v5" />
    </>
  ),
  close: (
    <>
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </>
  ),
  settings: (
    <>
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  folder: (
    <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />
  ),
  file: (
    <>
      <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
      <path d="M14 2v4a2 2 0 0 0 2 2h4" />
      <path d="M10 9H8" />
      <path d="M16 13H8" />
      <path d="M16 17H8" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.3-4.3" />
    </>
  ),
  'caret-right': <path d="m9 18 6-6-6-6" />,
  'caret-down': <path d="m6 9 6 6 6-6" />,
  check: <path d="M20 6 9 17l-5-5" />,
};

export interface IconProps {
  readonly name: IconName;
  /** The grid step. 16 by default, 20 wherever the control is tall enough to carry it. */
  readonly size?: IconSize;
  /**
   * The name of the glyph, when it is the only name a control has. An icon inside a control that
   * already carries a label is decoration and stays `aria-hidden`, so a screen reader does not read
   * the same word twice.
   */
  readonly label?: string;
}

export function Icon({ name, size = 16, label }: IconProps): JSX.Element {
  return (
    <svg
      data-icon={name}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
      role={label === undefined ? undefined : 'img'}
      aria-label={label}
      aria-hidden={label === undefined ? true : undefined}
    >
      {PATHS[name]}
    </svg>
  );
}
