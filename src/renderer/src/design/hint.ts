/**
 * One hover label for the whole window, after the tooltip in T3 Code's `ui/tooltip.tsx` (MIT, see
 * `components/ui/NOTICE.md`) and Radix's delay group: the first label waits a beat, the next one
 * within a short window opens at once, so sweeping along a toolbar reads like Cursor's.
 *
 * It replaces the browser's own grey `title` box. A `title` is moved to `data-k-title` while the
 * pointer is on the element (so the native box never opens) and put back when it leaves, so the
 * attribute the tests and screen readers read is the same before and after. An icon-only control
 * with an `aria-label` and no visible words gets its label as the hint, which is how the collapsed
 * rail and every icon button say what they are.
 */
const OPEN_DELAY_MS = 450;
const WARM_WINDOW_MS = 400;
const GAP = 6;

let installed = false;

function hintText(el: HTMLElement): string | null {
  if (el.dataset.kTruncated !== undefined && !el.hasAttribute('title')) {
    const whole = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
    return whole === '' ? null : whole;
  }
  const title = el.getAttribute('title') ?? el.dataset.kTitle;
  if (title !== undefined && title !== null && title.trim() !== '') {
    const visible = el.innerText?.trim() ?? '';
    return title.trim() === visible ? null : title.trim();
  }
  const label = el.getAttribute('aria-label');
  if (label === null || label.trim() === '') return null;
  const visible = el.innerText?.trim() ?? '';
  return visible === '' ? label.trim() : null;
}

/** A line cut short by an ellipsis or a line clamp, so its hint is its own whole text. */
function truncated(el: HTMLElement): boolean {
  if (typeof getComputedStyle !== 'function') return false;
  const style = getComputedStyle(el);
  const clipped = style.textOverflow === 'ellipsis' || style.webkitLineClamp !== 'none';
  return clipped && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1);
}

function findTarget(node: EventTarget | null): HTMLElement | null {
  if (!(node instanceof Element)) return null;
  const el = node.closest<HTMLElement>('[title], [data-k-title], button[aria-label], a[aria-label], [role="button"][aria-label], [role="tab"][aria-label]');
  if (el !== null) return el;
  let walk: Element | null = node;
  for (let depth = 0; walk instanceof HTMLElement && depth < 3; depth += 1, walk = walk.parentElement) {
    if (truncated(walk)) {
      walk.dataset.kTruncated = '';
      return walk;
    }
  }
  return null;
}

export function installHint(): () => void {
  if (installed || typeof window === 'undefined' || typeof document === 'undefined') return () => undefined;
  installed = true;

  const box = document.createElement('div');
  box.className = 'k-hint';
  box.setAttribute('role', 'tooltip');
  box.setAttribute('aria-hidden', 'true');
  document.body.appendChild(box);

  let target: HTMLElement | null = null;
  let timer: number | undefined;
  let lastClosed = Number.NEGATIVE_INFINITY;

  const place = (el: HTMLElement): void => {
    const r = el.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    let top = r.top - b.height - GAP;
    if (top < GAP) top = r.bottom + GAP;
    let left = r.left + r.width / 2 - b.width / 2;
    left = Math.max(GAP, Math.min(left, window.innerWidth - b.width - GAP));
    box.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  };

  const open = (el: HTMLElement, text: string): void => {
    box.textContent = text;
    box.dataset.open = '';
    place(el);
  };

  const release = (): void => {
    window.clearTimeout(timer);
    timer = undefined;
    if (target !== null && target.dataset.kTitle !== undefined) {
      target.setAttribute('title', target.dataset.kTitle);
      delete target.dataset.kTitle;
    }
    if (box.dataset.open !== undefined) {
      delete box.dataset.open;
      lastClosed = performance.now();
    }
    target = null;
  };

  const over = (event: PointerEvent): void => {
    if (event.pointerType === 'touch') return;
    const el = findTarget(event.target);
    if (el === target) return;
    release();
    if (el === null) return;
    const text = hintText(el);
    if (text === null) return;
    target = el;
    const title = el.getAttribute('title');
    if (title !== null) {
      el.dataset.kTitle = title;
      el.removeAttribute('title');
    }
    const warm = performance.now() - lastClosed < WARM_WINDOW_MS;
    if (warm) open(el, text);
    else timer = window.setTimeout(() => open(el, text), OPEN_DELAY_MS);
  };

  const out = (event: PointerEvent): void => {
    if (target === null) return;
    const next = event.relatedTarget;
    if (next instanceof Node && target.contains(next)) return;
    release();
  };

  const close = (): void => release();

  document.addEventListener('pointerover', over, true);
  document.addEventListener('pointerout', out, true);
  document.addEventListener('pointerdown', close, true);
  document.addEventListener('keydown', close, true);
  window.addEventListener('scroll', close, true);
  window.addEventListener('blur', close);

  return () => {
    release();
    document.removeEventListener('pointerover', over, true);
    document.removeEventListener('pointerout', out, true);
    document.removeEventListener('pointerdown', close, true);
    document.removeEventListener('keydown', close, true);
    window.removeEventListener('scroll', close, true);
    window.removeEventListener('blur', close);
    box.remove();
    installed = false;
  };
}
