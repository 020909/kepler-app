// @vitest-environment jsdom
import { describe, expect, it, beforeEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { TERMS_STORAGE_KEY, TERMS_URL, PRIVACY_URL, TERMS_VERSION, acceptTerms, readTermsAcceptance, termsAccepted } from '../src/shared/terms';
import { TermsGate } from '../src/renderer/src/components/TermsGate';

class MemoryStorage {
  private readonly map = new Map<string, string>();
  getItem(key: string): string | null { return this.map.get(key) ?? null; }
  setItem(key: string, value: string): void { this.map.set(key, value); }
}

describe('first-launch Terms acceptance', () => {
  it('is not accepted on a fresh install', () => {
    expect(termsAccepted(new MemoryStorage())).toBe(false);
  });

  it('stores the version and the time, and is then accepted', () => {
    const storage = new MemoryStorage();
    const at = new Date('2026-12-08T22:00:00.000Z');
    acceptTerms(storage, at);
    expect(readTermsAcceptance(storage)).toEqual({ version: TERMS_VERSION, acceptedAt: '2026-12-08T22:00:00.000Z' });
    expect(termsAccepted(storage)).toBe(true);
    expect(TERMS_VERSION).toBe('2026-12-08');
  });

  it('asks again when the version changes', () => {
    const storage = new MemoryStorage();
    acceptTerms(storage, new Date(), '2026-12-08');
    expect(termsAccepted(storage, '2027-01-15')).toBe(false);
  });

  it('treats a damaged record as not accepted', () => {
    const storage = new MemoryStorage();
    storage.setItem(TERMS_STORAGE_KEY, '{not json');
    expect(termsAccepted(storage)).toBe(false);
  });
});

describe('the Terms screen', () => {
  let host: HTMLDivElement;
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement('div');
    document.body.replaceChildren(host);
  });

  it('links both documents, starts unticked, and continues only once ticked', () => {
    let accepted = 0;
    const root = createRoot(host);
    act(() => root.render(<TermsGate onAccept={() => { accepted += 1; }} />));
    const links = [...host.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(links).toEqual([TERMS_URL, PRIVACY_URL]);
    const box = host.querySelector<HTMLInputElement>('[data-terms-agree]')!;
    const go = host.querySelector<HTMLButtonElement>('[data-terms-continue]')!;
    expect(box.checked).toBe(false);
    expect(go.disabled).toBe(true);
    act(() => box.click());
    expect(go.disabled).toBe(false);
    act(() => go.click());
    expect(accepted).toBe(1);
    act(() => root.unmount());
  });
});
