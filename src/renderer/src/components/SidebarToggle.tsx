import type { JSX } from 'react';
import { toggleSidebar, useSidebarHidden } from '@renderer/state/sidebar';

/** The panel-left glyph (Lucide, ISC) that shows and hides the sidebar, as in Cursor and Codex. */
export function SidebarToggle({ className }: { readonly className?: string }): JSX.Element {
  const hidden = useSidebarHidden();
  const label = hidden ? 'Show sidebar' : 'Hide sidebar';
  return (
    <button
      type="button"
      className={`sidebar-toggle${className === undefined ? '' : ` ${className}`}`}
      aria-label={label}
      aria-pressed={!hidden}
      aria-keyshortcuts="Meta+B Control+B"
      title={`${label} ⌘B`}
      data-sidebar-toggle
      onClick={toggleSidebar}
    >
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <path d="M9 3v18" />
      </svg>
    </button>
  );
}
