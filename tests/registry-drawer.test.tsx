import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RegistryDrawer, dayOf, shortHex } from '../src/renderer/src/components/RegistryDrawer.tsx';
import { commandFor } from '../src/renderer/src/state/keys.ts';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import type { Admission, RegistryEntry, RegistryListing } from '../src/shared/registry.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ENTRY: RegistryEntry = {
  version: 1,
  address: 'a1b2c3d4e5f60718',
  claimId: 'blake3-claim-seven-pins',
  policy: 'blake3-act-policy',
  writtenAt: '2026-11-25T09:30:00.000Z',
  interval: '65.4% [61.1%, 69.4%] · wilson-score',
  referenceSetRoot: 'blake3-9000',
  referenceSetFile: 'evidence/9000.json',
  rig: {
    version: 1,
    attemptId: 'eval-0',
    hostname: 'lab-desk',
    platform: 'darwin 25.0.0',
    arch: 'x64',
    cpu: 'Intel',
    cores: 6,
    memoryGb: 16,
    python: '3.11.9',
    pythonPath: '/lab/python',
    torch: null,
    gpu: null,
    recordedAt: '2026-11-25T09:00:00.000Z',
  },
  rigAbsence: null,
  admittedAt: '2026-11-25T10:00:00.000Z',
  checkedAt: '2026-11-25T10:00:00.000Z',
  method: 'the bundle checked the way kepler verify checks one',
  identity: 'signed by blake3-key-abc123 · identity unverified · pin this key to say whose it is',
  keyId: 'blake3-key-abc123',
  pinnedAt: null,
  report: [
    'bundle   bundle',
    'files    3 of 3 match the manifest',
    'root     blake3-a1b2c3d4e5f60718',
    'claim    blake3-claim-seven-pins · complete · 7 of 7 pins',
    'verdict  ok',
  ],
  files: [
    { path: 'claim.json', hash: 'aa', size: 1200 },
    { path: 'evidence/eval_info.json', hash: 'bb', size: 220 },
  ],
  pins: [
    { name: 'policy', value: 'blake3-act-policy', why: 'the policy configuration this number is about' },
    { name: 'rig', value: 'blake3-rig-digest', why: 'the dataset and machine the measurement happened on' },
  ],
  status: 'verified',
  stale: null,
};

const LISTING: RegistryListing = { entries: [ENTRY], unreadable: [] };

function install(bridge: unknown): void {
  (window as unknown as { kepler: unknown }).kepler = bridge;
}

async function settle(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('the registry drawer', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    useKeplerStore.setState({ registryOpen: true });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    useKeplerStore.setState({ registryOpen: false });
    delete (window as unknown as { kepler?: unknown }).kepler;
  });

  it('opens on Cmd Shift G, toggling so the same key leaves it', () => {
    expect(
      commandFor({ key: 'g', metaKey: true, shiftKey: true }, { station: 'code', tempo: 'take', typing: false }),
    ).toEqual({ kind: 'registry' });
    useKeplerStore.getState().setRegistryOpen(!useKeplerStore.getState().registryOpen);
    expect(useKeplerStore.getState().registryOpen).toBe(false);
  });

  it('reads the store over the live channel on open, and lists what it holds', async () => {
    const registry = vi.fn(async () => LISTING);
    install({ registry });
    await act(async () => {
      root.render(<RegistryDrawer />);
    });
    await settle();

    expect(registry).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-registry-summary]')?.textContent).toBe('1 policy admitted · every one verifies');
    expect(container.querySelector('[data-registry-entry]')?.getAttribute('data-entry-status')).toBe('verified');
    expect(container.querySelector('[data-registry-entry]')?.textContent).toContain('verified');
    expect(container.querySelector('[data-registry-entry]')?.textContent).toContain('lab-desk');
  });

  it('says the profile holds nothing rather than drawing an empty page', async () => {
    install({ registry: vi.fn(async () => ({ entries: [], unreadable: [] })) });
    await act(async () => {
      root.render(<RegistryDrawer />);
    });
    await settle();
    expect(container.querySelector('[data-registry-summary]')?.textContent).toBe(
      'no policy has been admitted into this profile yet',
    );
    expect(container.querySelector('[data-registry]')?.getAttribute('data-registry')).toBe('empty');
  });

  it('says the build exposes no registry rather than showing a store with no entries', async () => {
    install({});
    await act(async () => {
      root.render(<RegistryDrawer />);
    });
    await settle();
    expect(container.querySelector('[data-registry-summary]')?.textContent).toBe(
      'nothing was read: this build exposes no registry',
    );
  });

  it('says the key is unverified, and names the day a person pinned it once they press', async () => {
    const pinRegistryKey = vi.fn(async () => ({
      pinned: { keyId: 'blake3-key-abc123', label: 'the key that signed the claim', pinnedAt: '2026-11-26T09:00:00.000Z' },
      reason: null,
    }));
    install({ registry: vi.fn(async () => LISTING), pinRegistryKey });
    await act(async () => {
      root.render(<RegistryDrawer />);
    });
    await settle();

    await act(async () => {
      (container.querySelector('[data-registry-entry] button') as HTMLButtonElement).click();
    });
    await settle();

    expect(container.querySelector('[data-registry-identity]')?.getAttribute('data-registry-identity')).toBe('unverified');
    expect(container.querySelector('[data-registry-identity]')?.textContent).toContain('identity unverified');

    await act(async () => {
      (container.querySelector('[data-registry-pin-key]') as HTMLButtonElement).click();
    });
    await settle();

    expect(pinRegistryKey).toHaveBeenCalledWith('a1b2c3d4e5f60718');
    expect(container.querySelector('[data-registry-identity]')?.getAttribute('data-registry-identity')).toBe('pinned');
    expect(container.querySelector('[data-registry-identity]')?.textContent).toBe(
      'signed by blake3-key-abc123 · pinned by you on 2026-11-26',
    );
    expect(container.querySelector('[data-registry-pin-key]')).toBeNull();
  });

  it('opens an entry to the bundle files, the claim pins and the five-line report', async () => {
    install({ registry: vi.fn(async () => LISTING) });
    await act(async () => {
      root.render(<RegistryDrawer />);
    });
    await settle();

    await act(async () => {
      (container.querySelector('[data-registry-entry] button') as HTMLButtonElement).click();
    });
    await settle();

    expect(container.querySelectorAll('[data-registry-file]')).toHaveLength(2);
    expect(container.querySelector('[data-registry-interval]')?.textContent).toBe(
      '65.4% [61.1%, 69.4%] · wilson-score',
    );
    expect(container.querySelectorAll('[data-registry-pin]')).toHaveLength(2);
    const lines = [...container.querySelectorAll('[data-registry-report="entry"] [data-registry-line]')].map(
      (row) => row.textContent,
    );
    expect(lines).toEqual(ENTRY.report);
  });

  it('admit: a picker press and an admit press reach the live channel and print the report it answers', async () => {
    const answer: Admission = { admitted: true, entry: ENTRY, reason: null, report: ENTRY.report, reused: false };
    const openFolder = vi.fn(async () => '/lab/bundles/pusht-654');
    const admitBundle = vi.fn(async () => answer);
    install({ registry: vi.fn(async () => ({ entries: [], unreadable: [] })), openFolder, admitBundle });
    await act(async () => {
      root.render(<RegistryDrawer />);
    });
    await settle();

    await act(async () => {
      (container.querySelector('[data-registry-choose]') as HTMLButtonElement).click();
    });
    await settle();
    expect(openFolder).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-registry-chosen]')?.textContent).toBe('/lab/bundles/pusht-654');

    await act(async () => {
      (container.querySelector('[data-registry-admit]') as HTMLButtonElement).click();
    });
    await settle();

    expect(admitBundle).toHaveBeenCalledWith('/lab/bundles/pusht-654');
    expect(container.querySelector('[data-registry-admitted]')?.getAttribute('data-registry-admitted')).toBe('admitted');
    const lines = [...container.querySelectorAll('[data-registry-report="admission"] [data-registry-line]')].map(
      (row) => row.textContent,
    );
    expect(lines).toEqual(ENTRY.report);
  });

  it('shows the refusal and the report when the suite refuses, and admits nothing', async () => {
    const refused: Admission = {
      admitted: false,
      entry: null,
      reason: 'the claim names reference set 9000 and no file in this bundle carries it',
      report: [
        'bundle   bundle',
        'files    2 of 2 match the manifest',
        'root     blake3-ffee',
        'claim    blake3-claim · complete · 7 of 7 pins',
        'verdict  refused: the claim names reference set 9000 and no file in this bundle carries it',
      ],
      reused: false,
    };
    install({
      registry: vi.fn(async () => ({ entries: [], unreadable: [] })),
      openFolder: vi.fn(async () => '/lab/bundles/broken'),
      admitBundle: vi.fn(async () => refused),
    });
    await act(async () => {
      root.render(<RegistryDrawer />);
    });
    await settle();
    await act(async () => {
      (container.querySelector('[data-registry-choose]') as HTMLButtonElement).click();
    });
    await settle();
    await act(async () => {
      (container.querySelector('[data-registry-admit]') as HTMLButtonElement).click();
    });
    await settle();

    expect(container.querySelector('[data-registry-admitted]')?.getAttribute('data-registry-admitted')).toBe('refused');
    expect(container.querySelector('[data-registry-admitted]')?.textContent).toContain(
      'the claim names reference set 9000 and no file in this bundle carries it',
    );
    expect(container.querySelector('[data-registry-report="admission"]')?.textContent).toContain('verdict  refused:');
    expect(container.querySelectorAll('[data-registry-entry]')).toHaveLength(0);
  });

  it('says a stale entry is stale on the day it was first found so', async () => {
    const stale: RegistryEntry = {
      ...ENTRY,
      status: 'stale',
      stale: { since: '2026-11-27T08:00:00.000Z', reason: 'evidence/eval_info.json hashes bb, and the manifest says cc' },
    };
    install({ registry: vi.fn(async () => ({ entries: [stale], unreadable: [] })) });
    await act(async () => {
      root.render(<RegistryDrawer />);
    });
    await settle();
    expect(container.querySelector('[data-registry-summary]')?.textContent).toBe('1 policy admitted · 1 stale');
    expect(container.querySelector('[data-registry-entry]')?.textContent).toContain('stale since 27 Nov 2026');

    await act(async () => {
      (container.querySelector('[data-registry-entry] button') as HTMLButtonElement).click();
    });
    await settle();
    expect(container.querySelector('[data-registry-stale]')?.textContent).toBe(
      'stale since 27 Nov 2026: evidence/eval_info.json hashes bb, and the manifest says cc',
    );
  });

  it('names a store folder that did not read as an entry rather than listing fewer policies', async () => {
    install({ registry: vi.fn(async () => ({ entries: [], unreadable: ['ffee00'] })) });
    await act(async () => {
      root.render(<RegistryDrawer />);
    });
    await settle();
    expect(container.querySelector('[data-registry-unreadable]')?.textContent).toBe(
      '1 folder in the store did not read as an entry: ffee00',
    );
    expect(container.querySelector('[data-registry]')?.getAttribute('data-registry')).toBe('empty');
  });

  it('formats a date from UTC parts and reads a digest as eight characters', () => {
    expect(dayOf('2026-11-25T23:59:00.000Z')).toBe('25 Nov 2026');
    expect(dayOf('2026-11-26T00:01:00.000Z')).toBe('26 Nov 2026');
    expect(dayOf(null)).toBe('never recorded');
    expect(shortHex('blake3-a1b2c3d4e5f6')).toBe('a1b2c3d4');
    expect(shortHex('a1b2')).toBe('a1b2');
  });
});
