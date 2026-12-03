/**
 * The cursor spotlight, after Magic UI's Magic Card (MIT, magicui.design/r/magic-card): a soft
 * light that follows the pointer across a card. Magic UI drives it with `motion` springs per card;
 * here one listener for the whole window writes the pointer's position into two custom properties
 * on the card under it, and `spotlight.css` paints the light from them. A3 keeps it neutral: the
 * light is a few per cent of the ink, never a hue.
 */
export const SPOTLIGHT_SELECTOR = [
  '[data-spotlight]',
  '.data-way-card',
  '.loop-card',
  '.loop-command',
  '[data-slot="settings-group"]',
  '.attribution',
  '.cross-sim',
  '.evaluate-suites',
  '.operation-form',
  '.loop-absent',
  '.loop-result',
  '.loop-claim',
  '.loop-failures',
  '[data-train-view-body] > :is(.expectation, .runbar, .fit, .shelf, .lanes)',
].join(', ');

let installed = false;

export function installSpotlight(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  let current: HTMLElement | null = null;
  window.addEventListener(
    'pointermove',
    (event) => {
      const target = event.target instanceof Element ? event.target.closest<HTMLElement>(SPOTLIGHT_SELECTOR) : null;
      if (current !== null && current !== target) current.removeAttribute('data-spot');
      current = target;
      if (target === null) return;
      const box = target.getBoundingClientRect();
      target.style.setProperty('--spot-x', `${event.clientX - box.left}px`);
      target.style.setProperty('--spot-y', `${event.clientY - box.top}px`);
      target.setAttribute('data-spot', 'on');
    },
    { passive: true },
  );
  window.addEventListener('pointerleave', () => current?.removeAttribute('data-spot'));
}
