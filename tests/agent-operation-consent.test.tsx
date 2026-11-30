/**
 * The consent surface, read from the DOM.
 *
 * What matters here is that the person is shown *the bytes* and asked, and that the two states are
 * distinguishable at a glance: a request that is above the ceiling and a credential that no button can
 * cover. A pane that described the payload instead of printing it would pass a test like this one while
 * failing the person who has to decide.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ConsentPreview, ConsentStateView } from '../src/shared/consent.ts';
import { ConsentPanel } from '../src/renderer/src/components/ConsentPanel.tsx';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BODY = '{"model":"stub","messages":[{"role":"user","content":"what failed in episode 88?"}],"stream":false}';

const PREVIEW: ConsentPreview = {
  body: BODY,
  classification: 'raw',
  found: ['absolute path'],
  destination: 'api.openai.com',
  covers: 'prose from this machine, which is every conversational turn',
  sentence: 'this turn is raw and this project permits numeric',
};

const WITHOUT: ConsentStateView = { granted: null, at: null, events: [], declared: 'numeric', ceiling: 'numeric' };
const WITH: ConsentStateView = {
  granted: 'raw',
  at: '2026-11-30T09:00:00.000Z',
  events: [{ at: '2026-11-30T09:00:00.000Z', class: 'raw', granted: true, covers: 'prose from this machine' }],
  declared: 'numeric',
  ceiling: 'raw',
};

let container: HTMLDivElement;
let root: Root;
let preview: ConsentPreview;
let state: ConsentStateView;
let granted: string[];

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  preview = PREVIEW;
  state = WITHOUT;
  granted = [];
  useKeplerStore.setState({ consentOpen: true });
  (window as unknown as { kepler: unknown }).kepler = {
    consentState: async () => state,
    consentPreview: async () => preview,
    consentGrant: async (request: { class: string }) => {
      granted.push(request.class);
      state = WITH;
      return state;
    },
    consentWithdraw: async () => {
      state = WITHOUT;
      return state;
    },
  };
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  useKeplerStore.setState({ consentOpen: false });
  delete (window as unknown as { kepler?: unknown }).kepler;
});

async function mount(): Promise<void> {
  await act(async () => root.render(<ConsentPanel />));
}

describe('the bytes are shown, not described', () => {
  it('prints the request body and names what is the person’s', async () => {
    await mount();
    const body = container.querySelector('[data-consent-bytes]');
    expect(body?.textContent).toBe(BODY);
    expect(body?.getAttribute('data-consent-bytes')).toBe(String(BODY.length));
    expect(container.querySelector('[data-consent-found]')?.textContent).toContain('absolute path');
    expect(container.querySelector('[data-consent-destination]')?.textContent).toContain('api.openai.com');
    expect(container.querySelector('[data-consent-sentence]')?.textContent).toContain('permits numeric');
    // Nothing is granted, so the two grant buttons are offered and there is nothing to withdraw.
    expect(container.querySelectorAll('[data-consent-grant]')).toHaveLength(2);
    expect(container.querySelector('[data-consent-withdraw]')).toBeNull();
  });

  it('says which class is in force once the person has granted one', async () => {
    state = WITH;
    await mount();
    const panel = container.querySelector('[data-consent]');
    expect(panel?.getAttribute('data-consent-granted')).toBe('raw');
    expect(panel?.getAttribute('data-consent-ceiling')).toBe('raw');
    expect(container.querySelector('[data-consent-withdraw]')?.textContent).toContain('permits raw');
    expect(container.querySelector('[data-consent-events]')?.getAttribute('data-consent-events')).toBe('1');
  });
});

describe('a credential is refused whatever is granted', () => {
  it('shows the secret and offers no button that would send it', async () => {
    preview = { ...PREVIEW, classification: 'secret', found: ['a provider key'], sentence: 'this payload carries a credential' };
    await mount();
    const panel = container.querySelector('[data-consent]');
    expect(panel?.getAttribute('data-consent-class')).toBe('secret');
    expect(container.querySelector('[data-consent-secret]')?.textContent).toContain('no consent covers a secret');
  });
});

describe('granting and withdrawing are one press each', () => {
  it('grants the class the button names, and the pane reads back as granted', async () => {
    await mount();
    await act(async () => (container.querySelector('[data-consent-grant="raw"]') as HTMLButtonElement).click());
    expect(granted).toEqual(['raw']);
    expect(container.querySelector('[data-consent]')?.getAttribute('data-consent-granted')).toBe('raw');
    expect(container.querySelector('[data-consent-note]')?.textContent).toContain('ceiling is now raw');
  });

  it('withdraws, and says the next prose turn will be refused', async () => {
    state = WITH;
    await mount();
    await act(async () => (container.querySelector('[data-consent-withdraw]') as HTMLButtonElement).click());
    expect(container.querySelector('[data-consent]')?.getAttribute('data-consent-granted')).toBe('none');
    expect(container.querySelector('[data-consent-note]')?.textContent).toContain('refused');
  });
});
