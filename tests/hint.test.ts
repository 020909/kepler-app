// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installHint } from '../src/renderer/src/design/hint';

/*
 * The window's one hover label: a `title` shows in Kepler's own card instead of the browser's
 * grey box, the attribute is back when the pointer leaves, and an icon-only control says its
 * accessible name.
 */
describe('hover hint', () => {
  let uninstall: () => void;
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '';
    uninstall = installHint();
  });
  afterEach(() => {
    uninstall();
    vi.useRealTimers();
  });

  const over = (el: Element) => el.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' } as PointerEventInit));
  const out = (el: Element) => el.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, pointerType: 'mouse' } as PointerEventInit));
  const box = () => document.querySelector('.k-hint') as HTMLElement;

  it('shows a title in its own card after a beat and puts the title back on leave', () => {
    const span = document.createElement('span');
    span.textContent = '…/a/b';
    span.title = '/Users/x/runs/a/b';
    document.body.appendChild(span);
    over(span);
    expect(span.hasAttribute('title')).toBe(false);
    expect(box().dataset.open).toBeUndefined();
    vi.advanceTimersByTime(500);
    expect(box().dataset.open).toBe('');
    expect(box().textContent).toBe('/Users/x/runs/a/b');
    out(span);
    expect(span.getAttribute('title')).toBe('/Users/x/runs/a/b');
    expect(box().dataset.open).toBeUndefined();
  });

  it('names an icon-only button by its accessible name', () => {
    const button = document.createElement('button');
    button.setAttribute('aria-label', 'Settings');
    button.innerHTML = '<svg aria-hidden="true"></svg>';
    Object.defineProperty(button, 'innerText', { value: '' });
    document.body.appendChild(button);
    over(button);
    vi.advanceTimersByTime(500);
    expect(box().textContent).toBe('Settings');
  });

  it('says nothing over a button whose words are already on it', () => {
    const button = document.createElement('button');
    button.setAttribute('aria-label', 'Run');
    Object.defineProperty(button, 'innerText', { value: 'Run' });
    document.body.appendChild(button);
    over(button);
    vi.advanceTimersByTime(500);
    expect(box().dataset.open).toBeUndefined();
  });
});

describe('hover hint over a line cut short', () => {
  it('shows the whole text of an ellipsised line that has no title', () => {
    vi.useFakeTimers();
    document.body.innerHTML = '';
    const uninstall = installHint();
    const p = document.createElement('p');
    p.textContent = 'a long sentence that the ellipsis cut short';
    p.style.textOverflow = 'ellipsis';
    Object.defineProperty(p, 'scrollWidth', { value: 400 });
    Object.defineProperty(p, 'clientWidth', { value: 100 });
    document.body.appendChild(p);
    p.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' } as PointerEventInit));
    vi.advanceTimersByTime(500);
    expect((document.querySelector('.k-hint') as HTMLElement).textContent).toBe('a long sentence that the ellipsis cut short');
    uninstall();
    vi.useRealTimers();
  });
});
