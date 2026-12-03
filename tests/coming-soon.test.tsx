// @vitest-environment jsdom
/**
 * Two labels a person can read off a screenshot, and the documents that have to agree with them.
 *
 * The owner asked for the second engine and cloud models to say **coming soon**. A label is only
 * worth writing down if it is checkable, so this file holds the three things that could drift:
 *
 *  1. The words. `COMING_SOON` is one literal in `src/shared/coming-soon.ts`; every surface imports
 *     it and every document is asserted against it, so a page and a window cannot say it differently.
 *  2. The offer. The model picker must not present a cloud provider as a choice that works: each
 *     hosted option carries the phrase and is disabled, and the one provider this beta can reach is
 *     the one it opens on. The cross-simulator panel must show the phrase in both of its states —
 *     no report yet, and a report — because the header is the only place the surface speaks about
 *     the second engine.
 *  3. The reason beside the label. "Coming soon" with no clause is the softening the claim rules
 *     forbid, so each label carries what it waits on and that clause is asserted here.
 *
 * The last case is a subtraction: the documents used to quote the panel as saying `second engine
 * unavailable`, and the panel never says that. A phrase a surface does not print is a claim the
 * documents must stop making, and the only check that catches a page drifting back is a scan.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CLOUD_MODELS_COMING_SOON, COMING_SOON, SECOND_ENGINE_COMING_SOON } from '../src/shared/coming-soon.ts';
import { PROVIDER_KINDS, isCloudProvider, PROVIDER_LABELS } from '../src/shared/agent.ts';
import { SETTINGS_GROUPS } from '../src/shared/settings.ts';
import { ModelRow } from '../src/renderer/src/components/ModelRow.tsx';
import { CrossSimPanel } from '../src/renderer/src/stations/compare/CrossSimPanel.tsx';
import { OperationPane } from '../src/renderer/src/components/OperationPane.tsx';
import { useKeplerStore } from '../src/renderer/src/state/store.ts';
import type { AgentStatus } from '../src/shared/agent.ts';
import type { OperationCatalogueView } from '../src/shared/operation.ts';
import type { CrossSimReport, SolverConfig } from '../src/shared/simulator-cross-sim.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROOT = path.resolve(import.meta.dirname, '..');

/**
 * The documents a person reads for what this beta can and cannot do, and which of the two absences
 * each one has to carry. The flags are what stops "the page says the phrase once somewhere" from
 * passing: a page that speaks about both things has to say it about both, in a line that names the
 * thing, and a page that speaks about one has to say it there.
 */
const DOCUMENTS: readonly { readonly file: string; readonly engine: boolean; readonly cloud: boolean }[] = [
  { file: 'docs/limitations.md', engine: true, cloud: true },
  { file: 'docs/release-notes-0.9.0-beta.1.md', engine: true, cloud: true },
  { file: 'docs/quickstart.md', engine: true, cloud: true },
  { file: 'docs/faq.md', engine: true, cloud: true },
  { file: 'docs/LAUNCH-PLAN.md', engine: true, cloud: true },
  { file: 'docs/cross-sim.md', engine: true, cloud: false },
  { file: 'docs/capability-matrix.md', engine: true, cloud: false },
];

/** A line that says the phrase and names the thing, which is what a reader takes away from it. */
function labels(text: string, phrase: RegExp): boolean {
  return text
    .split('\n')
    .some((line) => line.toLowerCase().includes(COMING_SOON) && phrase.test(line));
}

describe('the coming-soon vocabulary', () => {
  it('is one literal, and both labels carry it', () => {
    expect(COMING_SOON).toBe('coming soon');
    expect(SECOND_ENGINE_COMING_SOON.startsWith(`second engine: ${COMING_SOON}`)).toBe(true);
    expect(CLOUD_MODELS_COMING_SOON.startsWith(`cloud models: ${COMING_SOON}`)).toBe(true);
  });

  it('carries the reason beside each label rather than a date', () => {
    // The clause is what the thing waits on. A label with no clause is the softening this build
    // forbids, and a date would be a promise no lane can keep.
    expect(SECOND_ENGINE_COMING_SOON).toMatch(/pybullet/i);
    expect(SECOND_ENGINE_COMING_SOON).toMatch(/no macos wheel/i);
    expect(CLOUD_MODELS_COMING_SOON).toMatch(/no cloud key/i);
    expect(SECOND_ENGINE_COMING_SOON).not.toMatch(/\bq[1-4]\b|20\d\d|january|february|march|april|may|june|july|august|september|october|november|december/i);
    expect(CLOUD_MODELS_COMING_SOON).not.toMatch(/\bq[1-4]\b|20\d\d|january|february|march|april|may|june|july|august|september|october|november|december/i);
  });

  it('says the same words in every document a person reads about the two features', () => {
    for (const { file, engine, cloud } of DOCUMENTS) {
      const text = readFileSync(path.join(ROOT, file), 'utf8');
      expect(text.toLowerCase(), `${file} does not carry "${COMING_SOON}"`).toContain(COMING_SOON);
      if (engine) expect(labels(text, /second engine|pybullet|two-engine|second one/i), `${file} never says the second engine is ${COMING_SOON}`).toBe(true);
      if (cloud) expect(labels(text, /cloud/i), `${file} never says cloud models are ${COMING_SOON}`).toBe(true);
    }
  });

  it('no longer quotes the panel as saying words the panel does not print', () => {
    const stale = 'second engine unavailable';
    const files = [
      ...DOCUMENTS.map((entry) => entry.file),
      'docs/decisions-beta.md',
      'docs/probes.md',
      'docs/adapters.md',
      'docs/beta-scope.md',
      'docs/launch-gate.md',
    ];
    for (const file of files) {
      expect(readFileSync(path.join(ROOT, file), 'utf8').toLowerCase(), `${file} still says "${stale}"`).not.toContain(stale);
    }
    for (const file of walk(path.join(ROOT, 'src'))) {
      expect(readFileSync(file, 'utf8').toLowerCase(), `${path.relative(ROOT, file)} still says "${stale}"`).not.toContain(stale);
    }
  });
});

/** Every source file under a directory, so a surface added later is scanned by existing here. */
function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const UNCONFIGURED: AgentStatus = {
  state: 'unconfigured',
  provider: null,
  key: { present: false, source: null },
  storage: 'this Mac’s login keychain, under kepler-agent-anthropic',
  sentence: 'No provider is configured, so the agent has nothing to ask.',
  ceiling: 'raw',
  sessionTokenCap: null,
  meter: { calls: 0, inputTokens: 0, outputTokens: 0, knownMicros: 0, unknownCalls: 0, startedAt: '2026-12-02T00:00:00.000Z' },
};

describe('the settings inventory labels the same two absences', () => {
  const rows = SETTINGS_GROUPS.flatMap((group) => group.rows);

  it('says cloud models are coming soon on every row that describes one', () => {
    for (const key of ['models.provider', 'models.endpoint', 'models.id', 'models.key']) {
      const row = rows.find((candidate) => candidate.key === key);
      expect(row, `the sheet has no ${key} row`).toBeDefined();
      expect(row?.description.toLowerCase(), `${key} describes a cloud model without the label`).toContain(COMING_SOON);
    }
  });

  it('says the second engine is coming soon where it asks for a PyBullet interpreter', () => {
    const row = rows.find((candidate) => candidate.key === 'simulation.pybullet');
    expect(row?.description.toLowerCase(), 'the PyBullet interpreter row offers a second engine with no label').toContain(COMING_SOON);
    expect(row?.description).toContain('no macOS wheel');
  });

  it('leaves the rows that are not about either alone', () => {
    for (const key of ['models.timeoutMs', 'models.budgetUsd', 'simulation.python', 'simulation.stepRate']) {
      const row = rows.find((candidate) => candidate.key === key);
      expect(row?.description.toLowerCase(), `${key} claims a coming-soon label it does not need`).not.toContain(COMING_SOON);
    }
  });
});

describe('the model picker offers no cloud model it cannot reach', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    useKeplerStore.setState({ operationOpen: false });
    delete (window as unknown as { kepler?: unknown }).kepler;
  });

  async function mount(status: AgentStatus): Promise<void> {
    (window as unknown as { kepler: unknown }).kepler = {
      agentStatus: async () => status,
      configureAgent: async () => status,
      saveAgentKey: async () => status,
    };
    await act(async () => root.render(<ModelRow open />));
  }

  // The picker is T3 Code's select (base-ui) since the A3 redesign: its options are the popup's
  // rows, opened from the trigger the way a person opens them.
  const openPicker = async (): Promise<HTMLElement[]> => {
    const trigger = container.querySelector('[aria-label="Provider"]') as HTMLElement;
    await act(async () => {
      trigger.focus();
      trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    });
    for (let tick = 0; tick < 5 && document.querySelectorAll('[role="option"]').length === 0; tick++) {
      await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
    }
    await act(async () => undefined);
    return [...document.querySelectorAll<HTMLElement>('[role="option"]')];
  };

  it('labels every hosted provider coming soon and disables it', async () => {
    await mount(UNCONFIGURED);
    const options = await openPicker();
    expect(options).toHaveLength(PROVIDER_KINDS.length);
    for (const kind of PROVIDER_KINDS) {
      const option = options.find((candidate) => candidate.textContent?.includes(PROVIDER_LABELS[kind]));
      expect(option, `the picker has no option for ${kind}`).toBeDefined();
      const disabled = option?.getAttribute('aria-disabled') === 'true' || option?.hasAttribute('data-disabled') === true;
      if (isCloudProvider(kind)) {
        expect(option?.textContent, `${kind} is offered without the label`).toContain(COMING_SOON);
        expect(disabled, `${kind} can be chosen`).toBe(true);
      } else {
        expect(option?.textContent).not.toContain(COMING_SOON);
        expect(disabled, `${kind} is the provider this beta can reach`).toBe(false);
      }
    }
  });

  it('opens on the provider this beta can reach', async () => {
    await mount(UNCONFIGURED);
    expect(container.querySelector('[aria-label="Provider"]')?.textContent).toContain(PROVIDER_LABELS.local);
    expect(container.querySelector('[data-model-coming-soon]')).toBeNull();
  });

  const SAVED_NIM: AgentStatus = {
    ...UNCONFIGURED,
    state: 'ready',
    provider: { kind: 'nim', model: 'z-ai/glm-5.3-flash', baseUrl: 'https://integrate.api.nvidia.com' },
    key: { present: true, source: 'keychain' },
    sentence: 'NVIDIA NIM is configured with the account’s model.',
  };

  it('says cloud models are coming soon beside a configured cloud provider, with the reason', async () => {
    await mount(SAVED_NIM);
    expect(container.querySelector('[data-model-value]')?.textContent).toContain(COMING_SOON);
    const line = container.querySelector('[data-model-coming-soon]')?.textContent ?? '';
    expect(line).toContain(COMING_SOON);
    expect(line).toContain('no cloud key');
  });

  it('offers no key field for a cloud provider that cannot answer', async () => {
    // The key form used to appear for every hosted kind, which is the offer this change removes: a
    // person could paste a key and still not be able to run a turn.
    await mount({ ...SAVED_NIM, state: 'no-key', key: { present: false, source: null } });
    expect(container.querySelector('[data-model-action="key"]')).toBeNull();
    expect(container.querySelector('[data-model-coming-soon]')?.textContent).toContain(COMING_SOON);
  });
});

const NEWTON: SolverConfig = { name: 'newton-euler', solver: 'newton', integrator: 'euler', iterations: 100, timestep: 0.002 };
const CG: SolverConfig = { name: 'cg-rk4', solver: 'cg', integrator: 'rk4', iterations: 20, timestep: 0.002 };

const REPORT: CrossSimReport = {
  kind: 'solver-variant',
  model: '/lab/menagerie/franka_emika_panda/scene.xml',
  format: 'mjcf',
  left: NEWTON,
  right: CG,
  seconds: 2,
  frames: 200,
  tolerance: 1e-3,
  angleTolerance: 1e-3,
  maxDivergence: 0.0028,
  firstDivergenceT: 0.02,
  tree: [{ link: 'link1', parent: 'world' }],
  links: [
    {
      link: 'link1', maxPositionError: 0.0028, maxAngleError: 0.0386, firstDivergenceT: 0.02, firstDivergenceFrame: 2,
      contactCountAtFirst: 0, contactCountAtFirstRight: 0, seriesStride: 1,
      series: [
        { t: 0.01, position: 0.001, angle: 0.01, leftContacts: 0, rightContacts: 0 },
        { t: 0.02, position: 0.0028, angle: 0.0386, leftContacts: 0, rightContacts: 0 },
      ],
    },
  ],
  worst: {
    link: 'link1', maxPositionError: 0.0028, maxAngleError: 0.0386, firstDivergenceT: 0.02, firstDivergenceFrame: 2,
    contactCountAtFirst: 0, contactCountAtFirstRight: 0, seriesStride: 1,
    series: [{ t: 0.02, position: 0.0028, angle: 0.0386, leftContacts: 0, rightContacts: 0 }],
  },
  engine: {
    left: { name: 'newton-euler', contacts: 0, iterations: 100, timestep: 0.002, startEnergy: 89.6, endEnergy: 89.2, energyDrift: -0.4 },
    right: { name: 'cg-rk4', contacts: 0, iterations: 20, timestep: 0.002, startEnergy: 89.6, endEnergy: 89.3, energyDrift: -0.3 },
  },
  budget: { perEngineMs: 60_000, totalMs: 120_000, elapsedMs: 4_866 },
  leftHash: 'aaa',
  rightHash: 'bbb',
  sentence: 'solver variant, not a second engine: newton-euler and cg-rk4 first differ past 1.00 mm at link1, t=0.020 s',
};

describe('the cross-simulator surface says the second engine is coming soon', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('says it with no report, beside the solver-variant label', () => {
    act(() => root.render(<CrossSimPanel report={null} />));
    const line = container.querySelector('[data-cross-sim-coming-soon]')?.textContent ?? '';
    expect(line).toContain(COMING_SOON);
    expect(line).toContain('PyBullet');
    expect(container.textContent).toContain('solver variant, not a second engine');
  });

  it('says it with a report too, so a person reading the numbers still sees what is missing', () => {
    act(() => root.render(<CrossSimPanel report={REPORT} />));
    expect(container.querySelector('[data-cross-sim-coming-soon]')?.textContent).toContain(COMING_SOON);
    expect(container.textContent).toContain('solver variant, not a second engine');
  });
});

describe('the agent pane names the absence instead of asking for a key', () => {
  let container: HTMLDivElement;
  let root: Root;

  const CATALOGUE: OperationCatalogueView = {
    tools: [],
    provider: 'scripted',
    scripted: true,
    sentence: 'this run is a script, not a model: a fixed three-call sequence through the real loop, gate and record. No provider is configured.',
    ceiling: 'numeric',
  };

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    useKeplerStore.setState({ operationOpen: true });
    (window as unknown as { kepler: unknown }).kepler = {
      operationCatalogue: async () => CATALOGUE,
      onOperationEntry: () => () => {},
    };
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    useKeplerStore.setState({ operationOpen: false });
    delete (window as unknown as { kepler?: unknown }).kepler;
  });

  it('says cloud models are coming soon where it used to tell a person to paste a key', async () => {
    await act(async () => root.render(<OperationPane />));
    expect(container.textContent).toContain(COMING_SOON);
    expect(container.textContent).toContain('no cloud key');
    expect(container.textContent).not.toContain('Add an Anthropic or OpenAI-compatible key below');
  });
});
