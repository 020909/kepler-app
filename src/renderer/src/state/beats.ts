import { useEffect } from 'react';
import { create } from 'zustand';
import { isStationId, type StationId } from '@renderer/design/shell';
import { useKeplerStore } from '@renderer/state/store';
import { DEMO_AUDIT } from '@renderer/stations/audit/canned';
import { cannedFor } from '@renderer/stations/code/canned';
import { fossilRootFromHash } from '@renderer/state/fossils';
import { useWorkbench } from '@renderer/state/workbench';
import { refusalSentence } from '../../../shared/refusal';

/**
 * The demo channel.
 *
 * A timed run has to drive the application without hunting for DOM nodes, so the
 * application exposes one call that puts it into the state where a beat is on
 * screen. It is a state change and nothing else: the same components render the
 * same states a person would see, and each surface announces its own readiness
 * after its content exists rather than on the mount of a container.
 *
 * A beat whose surface does not exist yet refuses by name instead of pretending,
 * because a runner that times a blank body is worse than a runner told which
 * surface is missing.
 */

export const BEATS = ['brief', 'compare', 'audit', 'code-proposal', 'handoff'] as const;

export type Beat = (typeof BEATS)[number];

export function isBeat(value: unknown): value is Beat {
  return typeof value === 'string' && (BEATS as readonly string[]).includes(value);
}

/** Which station each beat lives on, or null when its surface is not built. */
const BEAT_STATION: Readonly<Record<Beat, StationId | null>> = {
  brief: 'evaluate',
  compare: 'replay',
  audit: 'visualise',
  'code-proposal': 'code',
  handoff: 'evaluate',
};

/** The beats whose data the demo channel supplies, and their refusal when it cannot. */
const BEAT_MISSING: Readonly<Record<Beat, string | null>> = {
  brief: null,
  compare: null,
  audit: null,
  'code-proposal': null,
  handoff: null,
};

interface BeatState {
  beat: Beat | null;
  /** Set when the channel could not reach the state a beat needs. */
  failure: string | null;
  apply(beat: Beat | null): void;
  fail(reason: string | null): void;
}

export const useBeatStore = create<BeatState>()((set) => ({
  beat: null,
  failure: null,
  apply: (beat) => set({ beat, failure: null }),
  fail: (failure) => set({ beat: null, failure }),
}));

function root(): HTMLElement | null {
  return typeof document === 'undefined' ? null : document.documentElement;
}

/**
 * A beat that could not be reached says why on the root and in the console.
 *
 * The runner reads `data-beat-ready` and times out on a beat that never gets
 * there; this attribute is what a person reads afterwards to find out which
 * surface was missing rather than which beat was slow.
 */
export function markBeatFailure(beat: string, reason: string): void {
  const element = root();
  if (element !== null) {
    delete element.dataset['beatReady'];
    element.dataset['beatError'] = `${beat}: ${reason}`;
  }
  console.error(`demoBeat: ${beat}: ${reason}`);
}

/** Called by a surface once its own content is on screen, never by a container. */
export function markBeatReady(beat: Beat): void {
  const element = root();
  if (element !== null) {
    element.dataset['beatReady'] = beat;
  }
}

export function clearBeatReady(beat: Beat): void {
  const element = root();
  if (element !== null && element.dataset['beatReady'] === beat) {
    delete element.dataset['beatReady'];
  }
}

/**
 * Announces this surface as ready for a beat while it is showing that beat and
 * its content exists. Two conditions, both required: the wrong beat never claims
 * readiness, and a container with nothing in it never claims it either.
 */
export function useBeatReady(beat: Beat, ready: boolean): void {
  const current = useBeatStore((state) => state.beat);
  useEffect(() => {
    if (current !== beat || !ready) {
      return;
    }
    markBeatReady(beat);
    return () => clearBeatReady(beat);
  }, [beat, current, ready]);
}

const READY_TIMEOUT_MS = 10_000;

export interface DemoBeatResult {
  readonly ok: boolean;
  readonly beat?: Beat;
  readonly missing?: string;
  readonly reason?: string;
}

function waitForReady(beat: Beat): Promise<DemoBeatResult> {
  const started = Date.now();
  return new Promise((resolve) => {
    const poll = (): void => {
      if (root()?.dataset['beatReady'] === beat) {
        resolve({ ok: true, beat });
        return;
      }
      if (Date.now() - started > READY_TIMEOUT_MS) {
        resolve({ ok: false, reason: `${beat} did not render within ${READY_TIMEOUT_MS / 1000} seconds` });
        return;
      }
      setTimeout(poll, 50);
    };
    poll();
  });
}

/**
 * Puts the application into a beat's state and resolves when its content is on
 * screen. Returns a refusal naming the missing surface rather than a ready
 * attribute when the beat has no surface yet.
 */
export async function demoBeat(name: unknown): Promise<DemoBeatResult> {
  if (!isBeat(name)) {
    throw new Error(
      `demoBeat: unknown beat ${JSON.stringify(name)}. It knows ${BEATS.join(', ')}.`,
    );
  }
  const missing = BEAT_MISSING[name];
  if (missing !== null) {
    useBeatStore.getState().fail(`no surface for this beat: ${missing}`);
    return { ok: false, beat: name, missing };
  }

  const station = BEAT_STATION[name];
  if (station === null) {
    return { ok: false, beat: name, missing: name };
  }

  const store = useKeplerStore.getState();
  clearBeatReady(name);
  if (root() !== null) delete root()?.dataset['beatError'];
  useBeatStore.getState().apply(name);
  store.setStation(station);

  if (name === 'brief' || name === 'compare') {
    if (store.fossils.status === 'idle') {
      const fromHash = fossilRootFromHash(typeof window === 'undefined' ? '' : window.location.hash);
      if (fromHash === null) {
        useBeatStore.getState().fail(`no folder open for the ${name}`);
        return { ok: false, beat: name, reason: `no folder open for the ${name}` };
      }
      await store.openFossils(fromHash);
    }
    if (useKeplerStore.getState().fossils.status !== 'ready') {
      const reason = `the folder could not be read for the ${name}`;
      useBeatStore.getState().fail(reason);
      return { ok: false, beat: name, reason };
    }
  }

  if (name === 'audit') {
    if (useKeplerStore.getState().dataset.status === 'idle') {
      const params = new URLSearchParams(
        (typeof window === 'undefined' ? '' : window.location.hash).replace(/^#/, ''),
      );
      const folder = params.get('dataset');
      if (folder === null || folder.length === 0) {
        const reason = 'the audit beat needs an open dataset, and none is open';
        useBeatStore.getState().fail(reason);
        return { ok: false, beat: name, reason };
      }
      await useKeplerStore.getState().openDataset(folder);
    }
    if (useKeplerStore.getState().dataset.status !== 'ready') {
      const reason = 'the dataset could not be read for the audit beat';
      useBeatStore.getState().fail(reason);
      return { ok: false, beat: name, reason };
    }
    /**
     * The scan of the folder that is actually open, over the bridge, in front of whoever
     * is watching. A beat that showed a recorded report here would be the stitched demo
     * this channel exists to avoid.
     */
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    const root = useKeplerStore.getState().dataset;
    if (typeof bridge?.audit !== 'function' || root.status !== 'ready') {
      const reason = 'this build cannot scan a dataset, so the audit beat would have nothing to show';
      useBeatStore.getState().fail(reason);
      return { ok: false, beat: name, reason };
    }
    try {
      /**
       * The scan reports what it has when its budget runs out, and it reads the rows the
       * first fifty episodes occupy rather than the whole chunk, so the beat shows a live
       * scan of the folder in front of the room in about the time a person reads a sentence.
       */
      const report = await bridge.audit({ root: root.index.root, episodes: 50, budgetMs: 4_000 });
      useKeplerStore.getState().setAudit(report, 'live');
    } catch (error) {
      const reason = `the scan failed: ${refusalSentence(error)}`;
      useBeatStore.getState().fail(reason);
      return { ok: false, beat: name, reason };
    }
  }

  if (name === 'code-proposal') {
    const outcome = cannedFor('refused');
    if (outcome === null) {
      return { ok: false, beat: name, reason: 'the recorded proposal is missing' };
    }
    useKeplerStore.getState().setProposal(outcome);
  }

  return waitForReady(name);
}

/**
 * Installs the channel on `window.kepler`, beside the bridge the preload built,
 * and opens the folder a run named on its command line.
 *
 * The folder opens here rather than inside a station, because a station that has
 * not been visited yet cannot open anything and the runner would be waiting on a
 * surface that never mounted.
 */
export function installDemoChannel(): void {
  if (typeof window === 'undefined') return;
  // The bridge object is frozen by contextBridge, so the call arrives as a DOM
  // event the preload dispatches after the main process hands the beat back. A
  // second listener is harmless; a reassigned bridge crashes the whole shell.
  window.addEventListener('kepler:demo-beat', (event) => {
    const name = (event as CustomEvent<unknown>).detail;
    void demoBeat(name)
      .then((result) => {
        if (result.ok) return;
        markBeatFailure(String(name), result.missing ?? result.reason ?? 'the beat did not render');
      })
      .catch((error: unknown) => {
        markBeatFailure(String(name), refusalSentence(error));
      });
  });

  useKeplerStore.subscribe((state) => {
    const beat = useBeatStore.getState().beat;
    if (beat === null) return;
    const home = BEAT_STATION[beat];
    if (home !== null && state.station !== home) {
      useBeatStore.getState().apply(null);
      clearBeatReady(beat);
    }
  });

  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const folder = params.get('dataset');
  const store = useKeplerStore.getState();
  if (folder !== null && folder.length > 0 && store.dataset.status === 'idle') {
    void store.openDataset(folder);
  }
  const fossils = fossilRootFromHash(window.location.hash);
  if (fossils !== null && store.fossils.status === 'idle') {
    void store.openFossils(fossils);
  }
  /**
   * The workbench a capture opens. The hash names a real folder and a real file, and the
   * window walks it through the same project channels a person's folder dialog uses; the
   * hash is the harness's way of choosing the folder, not a second way to fill the panel.
   */
  const project = params.get('project');
  if (project !== null && project.length > 0 && useWorkbench.getState().root === null) {
    const file = params.get('file');
    void useWorkbench
      .getState()
      .openProject(project)
      .then(async () => {
        if (file === null) return;
        await useWorkbench.getState().openFile(file);
        const line = Number(params.get('line'));
        if (Number.isFinite(line) && line > 0) useWorkbench.getState().revealAt(file, line);
      });
    useKeplerStore.getState().setStation('code');
  }
  if (params.get('audit') === 'demo') {
    store.setAudit(DEMO_AUDIT);
  }
  if (params.get('proposal') !== null) {
    const outcome = cannedFor(params.get('proposal') as string);
    if (outcome !== null) store.setProposal(outcome);
  }
}

/** Used by the shell once, so the channel exists before the runner calls it. */
export function useDemoChannel(): void {
  useEffect(() => {
    installDemoChannel();
  }, []);
}

export function stationOfBeat(beat: Beat): StationId | null {
  const station = BEAT_STATION[beat];
  return station !== null && isStationId(station) ? station : null;
}
