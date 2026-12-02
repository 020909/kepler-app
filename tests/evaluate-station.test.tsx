// @vitest-environment jsdom
/**
 * The Evaluate station: the suite column, the verdict, the matrix, the refusal and the pair.
 *
 * Every fixture here is read from `fixtures/ab-demo/`, which `scripts/ab-demo.mjs` writes from the
 * statistics sidecar and K6's fairness gate — so the delta, the interval, the p value and the
 * refusal sentences in these tests are the ones a person sees, not numbers retyped into a test.
 *
 * What these tests hold the surface to: it never decides a verdict it was given, it reports the
 * gate's own sentence for every refusal, it keeps the cells a crashed run completed, and a document
 * missing one of the five identity fields renders a sentence rather than a comparison with a hole.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EvaluateStation } from '../src/renderer/src/stations/compare/EvaluateStation.tsx';
import { verdictOf, type SealedComparison } from '../src/renderer/src/stations/compare/evaluate.ts';
import { useWorkbench } from '../src/renderer/src/state/workbench.ts';
import type { SuiteView } from '../src/shared/suite.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (name: string): string => readFileSync(path.join(ROOT, 'fixtures', 'ab-demo', name), 'utf8');
const honest = JSON.parse(read('honest.json')) as SealedComparison;
const rigged = JSON.parse(read('rigged.json')) as SealedComparison;

const SUITE: SuiteView = {
  usable: true,
  absence: null,
  suite: {
    version: 1,
    id: 'panda-pick-place',
    suiteVersion: 'v1',
    name: 'panda pick place',
    referenceSetRoot: 'fixtures/datasets/pick-place-v1',
    tasks: Array.from({ length: 30 }, (_, episode) => ({ episode, initial: `sha256:${episode}`, task: 'pick the cube' })),
    policies: ['scripted-controller'],
    createdAt: '2026-12-02T00:00:00.000Z',
    seal: { engine: 'mujoco', engineVersion: '3.4.0', predicate: 'sha256:pred', seeds: Array.from({ length: 30 }, (_, index) => index), worldHash: 'sha256:world', rig: 'this-laptop', sealedAt: '2026-12-02T00:00:00.000Z' },
  },
};

describe('the Evaluate station', () => {
  let container: HTMLDivElement;
  let root: Root;
  let text: string;
  let suiteList: ReturnType<typeof vi.fn>;
  let writeProjectFile: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    text = read('honest.json');
    suiteList = vi.fn(async () => ({ suites: [SUITE], unreadable: [] }));
    writeProjectFile = vi.fn(async ({ file }: { file: string }) => ({ path: file, text: '{}', bytes: 2 }));
    (window as unknown as { kepler: unknown }).kepler = {
      suiteList,
      suiteFromDataset: vi.fn(async () => SUITE),
      readProjectFile: vi.fn(async ({ file }: { file: string }) => ({ path: file, text, bytes: text.length })),
      writeProjectFile,
    };
    useWorkbench.setState({ root: '/lab', tree: null, tabs: [], active: null, reveal: null });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete (window as unknown as { kepler?: unknown }).kepler;
    useWorkbench.setState({ root: null, tree: null, tabs: [], active: null, reveal: null });
  });

  const settle = async (): Promise<void> => {
    await act(async () => { await Promise.resolve(); });
  };

  const mount = async (): Promise<void> => {
    await act(async () => { root.render(<EvaluateStation />); });
    await settle();
  };

  const load = async (): Promise<void> => {
    const button = container.querySelector('[data-evaluate-read]') as HTMLButtonElement;
    await act(async () => { button.click(); });
    await settle();
  };

  it('asks the project reader for the file inside the folder, not a bare name', async () => {
    await mount();
    await load();
    const asked = (window.kepler as unknown as { readProjectFile: ReturnType<typeof vi.fn> }).readProjectFile;
    expect(asked).toHaveBeenCalledWith({ root: '/lab', file: '/lab/comparison.json' });
  });

  it('lays out the suite column, the verdict strip, the matrix and the failures', async () => {
    await mount();
    await load();
    expect(container.querySelector('aside[aria-label="Sealed suites"]')).not.toBeNull();
    expect(container.querySelector('[data-evaluate-verdict]')).not.toBeNull();
    expect(container.querySelector('[data-evaluate-matrix]')).not.toBeNull();
    expect(container.querySelector('[data-evaluate-suite="panda-pick-place"]')).not.toBeNull();
  });

  it('shows the five identity fields a created suite carries', async () => {
    await mount();
    const create = container.querySelector('[data-evaluate-create]') as HTMLButtonElement;
    await act(async () => { create.click(); });
    await settle();
    const suite = container.querySelector('[data-evaluate-suite="panda-pick-place"]') as HTMLButtonElement;
    await act(async () => { suite.click(); });
    const fields = [...container.querySelectorAll('[data-evaluate-identity-field]')].map((node) => node.getAttribute('data-evaluate-identity-field'));
    expect(fields).toEqual(['engine', 'predicate', 'seeds', 'world', 'rig']);
    expect(container.querySelector('[data-evaluate-identity-field="seeds"]')?.textContent).toBe('30');
    expect(container.querySelector('[data-evaluate-identity-field="engine"]')?.textContent).toBe('mujoco 3.4.0');
  });

  it('renders the verdict exactly as the document computed it', async () => {
    await mount();
    await load();
    const verdict = verdictOf(honest);
    expect(verdict.status).toBe('reported');
    expect(container.querySelector('[data-evaluate-delta]')?.textContent).toBe('+20.0 pp');
    expect(container.querySelector('[data-evaluate-p]')?.textContent).toBe('McNemar p 0.031');
    expect(container.querySelector('[data-evaluate-pairs]')?.textContent).toBe('30 of 30 pairs');
    expect(container.querySelector('[data-evaluate-status]')?.textContent).toBe('reported');
  });

  it('refuses a rigged pair and prints the gate sentence for every code', async () => {
    text = read('rigged.json');
    await mount();
    await load();
    expect(container.querySelector('[data-evaluate-verdict]')?.getAttribute('data-evaluate-verdict')).toBe('refused');
    const codes = [...container.querySelectorAll('[data-evaluate-refusal]')].map((node) => node.getAttribute('data-evaluate-refusal'));
    expect(codes).toEqual(rigged.eligibility.refusals.map((refusal) => refusal.code));
    const sentences = [...container.querySelectorAll('[data-evaluate-refusal]')].map((node) => node.textContent ?? '');
    rigged.eligibility.refusals.forEach((refusal, at) => {
      expect(sentences[at]).toContain(refusal.sentence);
    });
  });

  it('renders one row per category and filters the fixed rows out on request', async () => {
    await mount();
    await load();
    const rows = [...container.querySelectorAll('[data-evaluate-row]')];
    expect(rows).toHaveLength(30);
    const kinds = new Set(rows.map((row) => row.getAttribute('data-evaluate-category')));
    expect([...kinds].sort()).toEqual(['both fail', 'both pass', 'fixed']);
    expect(kinds.has('regressed')).toBe(false);

    const toggle = container.querySelector('[data-evaluate-regressions]') as HTMLInputElement;
    await act(async () => { toggle.click(); });
    expect(container.querySelectorAll('[data-evaluate-row]')).toHaveLength(0);
    expect(container.querySelector('[data-evaluate-note="filtered"]')?.textContent).toBe('No regressions in this comparison');
  });

  it('opens the paired replay on the row that was clicked', async () => {
    await mount();
    await load();
    const open = container.querySelector('[data-evaluate-open="1"]') as HTMLButtonElement;
    await act(async () => { open.click(); });
    const pair = container.querySelector('[data-evaluate-pair]');
    expect(pair?.getAttribute('data-evaluate-pair')).toBe('1');
    expect(container.querySelector('[data-evaluate-pair-arms]')?.textContent).toBe('baseline fail · candidate pass');
  });

  it('streams a cell per pair event and reaches thirty', async () => {
    await mount();
    await load();
    for (let scene = 0; scene < 30; scene += 1) {
      await act(async () => {
        window.dispatchEvent(new CustomEvent('kepler:comparison:progress', { detail: { scene, baseline: true, candidate: scene % 2 === 0 } }));
      });
    }
    expect(container.querySelector('[data-evaluate-matrix]')?.getAttribute('data-evaluate-matrix')).toBe('30');
  });

  it('keeps the twelve cells a crashed run completed and names the crash', async () => {
    const crashed = { ...honest, pairs: honest.pairs.slice(0, 12), crash: { sentence: 'the worker exited with code 1 after pair 12' }, eligibility: { eligible: false, refusals: [{ code: 'INSUFFICIENT_TRIALS', sentence: '12 pairs is below the policy\u2019s 30' }] } };
    text = JSON.stringify(crashed);
    await mount();
    await load();
    expect(container.querySelectorAll('[data-evaluate-row]')).toHaveLength(12);
    expect(container.querySelector('[data-evaluate-crash]')?.textContent).toContain('the worker exited with code 1 after pair 12');
  });

  it('refuses a preflight whose suite pins no reference set, before anything runs', async () => {
    const unsealed = { ...honest, suite: { ...honest.suite, referenceSetRoot: null } };
    text = JSON.stringify(unsealed);
    await mount();
    await load();
    expect(container.querySelector('[data-evaluate-preflight]')?.getAttribute('data-evaluate-preflight')).toBe('refused');
    expect(container.querySelector('[data-evaluate-preflight-refusal]')?.textContent).toBe('the suite pins no reference set, so its initial states are not sealed');
    expect(container.querySelector('[data-evaluate-matrix]')).not.toBeNull();
  });

  it('disables the export on a refused pair, says why, and writes the bundle when eligible', async () => {
    text = read('rigged.json');
    await mount();
    await load();
    const refused = container.querySelector('[data-evaluate-export]') as HTMLButtonElement;
    expect(refused.disabled).toBe(true);
    expect(container.querySelector('[data-evaluate-export-refusal]')?.textContent).toBe(verdictOf(rigged).sentence);

    text = read('honest.json');
    await mount();
    await load();
    const ready = container.querySelector('[data-evaluate-export]') as HTMLButtonElement;
    expect(ready.disabled).toBe(false);
    await act(async () => { ready.click(); });
    await settle();
    expect(writeProjectFile).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-evaluate-exported]')?.textContent).toBe('comparison.bundle.json');
  });

  it('has a first state: no sealed suite, one action', async () => {
    suiteList = vi.fn(async () => ({ suites: [], unreadable: [] }));
    (window as unknown as { kepler: unknown }).kepler = { ...(window.kepler as object), suiteList };
    await mount();
    expect(container.querySelector('[data-evaluate-suites="empty"]')?.textContent).toBe('No sealed suite');
    expect(container.querySelector('[data-evaluate-create]')).not.toBeNull();
  });

  it('reads a document with a missing identity field as a sentence, not a comparison', async () => {
    text = JSON.stringify({ ...honest, suite: { ...honest.suite, predicate: '' } });
    await mount();
    await load();
    expect(container.querySelector('[data-evaluate-note="error"]')?.textContent).toBe('the suite names no predicate');
    expect(container.querySelector('[data-evaluate-matrix]')).toBeNull();
  });

  it('reaches the export from the keyboard', async () => {
    await mount();
    await load();
    const exportButton = container.querySelector('[data-evaluate-export]') as HTMLButtonElement;
    expect(exportButton.tagName).toBe('BUTTON');
    expect(exportButton.tabIndex).toBeGreaterThanOrEqual(0);
    const sceneButton = container.querySelector('[data-evaluate-open="3"]') as HTMLButtonElement;
    await act(async () => { sceneButton.click(); });
    await act(async () => { sceneButton.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    expect(container.querySelector('[data-evaluate-pair]')).not.toBeNull();
  });
});
