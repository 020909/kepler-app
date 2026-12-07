/**
 * The focus model: one ring, no trap, and the place you were when an overlay closes.
 *
 * Three rules, each of which has been broken in this build at least once:
 *
 *  - **One visible ring.** `:focus-visible` in `shell.css` is the only outline the product draws.
 *    A surface that removes the outline and paints something else has two rings; a surface that
 *    removes it and paints nothing has none, and a keyboard user is lost.
 *  - **No trap.** A dialog may keep Tab inside itself while it is open, but closing it must return
 *    focus to the control that opened it. A drawer that sends focus to the top of the document
 *    makes the keyboard start over.
 *  - **Order is document order.** The rail, the context bar and the dock are laid out in the order
 *    a person reads them, so the traversal has no custom rules to remember.
 *
 * The list of focusable elements is computed rather than configured, because a hard-coded order is
 * a second copy of the DOM that goes stale the first time a panel is hidden.
 */

/** Everything a Tab stop can be, in document order. */
export const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** The tab stops inside a root, in document order. Elements rendered but hidden are not stops. */
export function focusablesIn(root: HTMLElement | Document = document): readonly HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter(
    (element) => !element.hasAttribute('hidden') && element.getAttribute('aria-hidden') !== 'true' && element.tabIndex >= 0 && element.closest('[inert]') === null,
  );
}

/**
 * The next stop from a position, wrapping at both ends. Used where a dialog keeps Tab inside
 * itself, and by the roving selection inside a list. It is a pure index so a test can hold every
 * key against every length without a browser.
 */
export function nextStop(length: number, current: number, direction: 1 | -1): number {
  if (length <= 0) return -1;
  if (current < 0) return direction === 1 ? 0 : length - 1;
  return (current + direction + length) % length;
}

/**
 * Remembers what was focused before an overlay opened and puts it back afterwards.
 *
 * The element is captured at open time rather than looked up on close: by the time a dialog closes,
 * the control that opened it may have re-rendered, and `document.activeElement` is then `body`.
 */
export interface FocusReturn {
  remember(): void;
  restore(): void;
}

export function createFocusReturn(doc: Document = document): FocusReturn {
  let previous: HTMLElement | null = null;
  return {
    remember(): void {
      previous = doc.activeElement instanceof HTMLElement ? doc.activeElement : null;
    },
    restore(): void {
      const target = previous;
      previous = null;
      // A element removed while the overlay was open cannot take focus back; `isConnected` is the
      // cheapest honest question, and falling through to nothing is better than focusing a ghost.
      if (target !== null && target.isConnected) target.focus();
    },
  };
}
