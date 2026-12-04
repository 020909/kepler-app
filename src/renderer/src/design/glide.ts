/**
 * The selection glides, as Linear's and Vercel's segmented controls and Cursor's mode switch do:
 * when the chosen tab changes, one indicator moves from the old tab to the new one instead of the
 * fill jumping. Rebuilt here (no code taken): one observer for the window finds every tab list and
 * radio group, measures the chosen item, and moves a single span under it with a transform.
 *
 * The indicator copies the look the chosen item already has, a fill or a bottom line, so a strip
 * keeps its own design and only gains the movement. Off under reduced motion: the span still
 * follows, it just does not travel.
 */
const GROUP = '[role="tablist"], [role="radiogroup"]';
const CHOSEN = ':scope > [aria-selected="true"], :scope > [aria-checked="true"], :scope > * > [aria-selected="true"], :scope > * > [aria-checked="true"]';

let installed = false;
const looks = new WeakMap<HTMLElement, { colour: string; radius: string }>();

function chosenIn(group: HTMLElement): HTMLElement | null {
  return group.querySelector<HTMLElement>(CHOSEN);
}

/** What the chosen item paints: a fill, a bottom line, or nothing worth moving. */
function lookOf(item: HTMLElement): { mode: 'fill' | 'line'; colour: string; radius: string } | null {
  const style = getComputedStyle(item);
  const fill = style.backgroundColor;
  if (fill !== '' && fill !== 'transparent' && !/rgba\(\s*0,\s*0,\s*0,\s*0\s*\)/.test(fill)) {
    return { mode: 'fill', colour: fill, radius: style.borderRadius };
  }
  const line = style.borderBottomColor;
  if (Number.parseFloat(style.borderBottomWidth) >= 1 && line !== '' && !/rgba\(\s*0,\s*0,\s*0,\s*0\s*\)/.test(line) && line !== 'transparent') {
    return { mode: 'line', colour: line, radius: '0px' };
  }
  return null;
}

function place(group: HTMLElement): void {
  const item = chosenIn(group);
  let glide = group.querySelector<HTMLElement>(':scope > .k-glide');
  if (item === null || item.offsetWidth === 0) {
    if (glide !== null) glide.style.opacity = '0';
    return;
  }
  // The look is read once, before the item's own paint is handed to the indicator.
  if (group.dataset.glide === undefined) {
    const look = lookOf(item);
    if (look === null) return;
    group.dataset.glide = look.mode;
    looks.set(group, { colour: look.colour, radius: look.radius });
  }
  if (glide === null) {
    glide = document.createElement('span');
    glide.className = 'k-glide';
    glide.setAttribute('aria-hidden', 'true');
    group.append(glide);
    // The first placement does not travel in from the corner.
    glide.dataset.fresh = 'yes';
  }
  if (getComputedStyle(group).position === 'static') group.style.position = 'relative';
  const left = item.offsetLeft;
  const top = item.offsetTop;
  const look = looks.get(group);
  if (look !== undefined) {
    glide.style.background = look.colour;
    glide.style.borderRadius = look.radius;
  }
  glide.style.width = `${item.offsetWidth}px`;
  glide.style.height = group.dataset.glide === 'line' ? '2px' : `${item.offsetHeight}px`;
  glide.style.transform =
    group.dataset.glide === 'line'
      ? `translate(${left}px, ${top + item.offsetHeight - 2}px)`
      : `translate(${left}px, ${top}px)`;
  glide.style.opacity = '1';
  if (glide.dataset.fresh === 'yes') {
    requestAnimationFrame(() => {
      if (glide !== null) delete glide.dataset.fresh;
    });
  }
}

function placeAll(root: ParentNode = document): void {
  for (const group of root.querySelectorAll<HTMLElement>(GROUP)) place(group);
}

export function installGlide(): void {
  if (installed || typeof window === 'undefined' || typeof MutationObserver === 'undefined') return;
  installed = true;
  let queued = false;
  const schedule = (): void => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      placeAll();
    });
  };
  new MutationObserver(schedule).observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['aria-selected', 'aria-checked', 'class', 'hidden'],
  });
  window.addEventListener('resize', schedule);
  // K30: the indicator copies a colour, so a theme change has to re-read it; otherwise light mode
  // keeps the dark fill it was born with (the Run pill read as grey on dark grey).
  const retint = (): void => {
    for (const group of document.querySelectorAll<HTMLElement>('[data-glide]')) {
      delete group.dataset.glide;
      looks.delete(group);
    }
    schedule();
  };
  new MutationObserver(retint).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', retint);
  schedule();
}
