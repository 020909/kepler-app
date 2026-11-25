/**
 * The tier one list keys. Unmodified letters, live whenever focus is not in a
 * text field, because the right hand is on the transport or on the arm (spec
 * 6.9). Kept apart from the component so the rules are a test.
 */

export type ListKey = 'next' | 'previous' | 'clear';

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  if (target.isContentEditable) {
    return true;
  }
  return target.closest('input, textarea, select, [contenteditable="true"]') !== null;
}

/** Which key this was, or null when the list should not act on it. */
export function listKeyOf(event: KeyboardEvent): ListKey | null {
  if (event.metaKey || event.ctrlKey || event.altKey) {
    return null;
  }
  if (event.defaultPrevented || isEditable(event.target)) {
    return null;
  }
  if (event.key === 'j' || event.key === 'J') {
    return 'next';
  }
  if (event.key === 'k' || event.key === 'K') {
    return 'previous';
  }
  if (event.key === 'Escape') {
    return 'clear';
  }
  return null;
}
