/**
 * The live channel, proven from both ends: a child's line leaves the launcher in main and arrives
 * in the page's own subscription, unchanged.
 *
 * This exists because the channel is a contract with a surface this thread does not own. A
 * broadcast nobody has received is a claim, not a feature: the page subscribes through the same
 * preload a panel uses, and the count it collects is the count printed here.
 */
import type { BrowserWindow } from 'electron';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import type { AttemptEventView, AttemptRecord, LaunchPlan } from '../../shared/attempt.ts';
import { rolloutArgv, type RolloutRequest } from '../../shared/rollout.ts';
import { simScripts, simRoots } from '../sim/index.ts';

export interface BridgeRun {
  readonly received: number;
  readonly kinds: readonly string[];
  readonly attemptIds: readonly string[];
  readonly state: string;
  readonly exitCode: number | null;
  readonly load: readonly number[];
  /** True when the page received the runner's own `take` objects rather than a summary. */
  readonly verbatimTakes: number;
  readonly windowReceiveMs: number | null;
}

export async function runBridgeLab(options: {
  readonly view: BrowserWindow;
  readonly python: string;
  readonly repoRoot: string;
  readonly episodes: number;
  readonly submit: (plan: LaunchPlan) => void;
  readonly read: (id: string) => AttemptRecord;
}): Promise<BridgeRun> {
  const workspace = await mkdtemp(path.join(os.tmpdir(), 'kepler-bridge-'));
  try {
    const request: RolloutRequest = {
      python: options.python,
      repoRoot: options.repoRoot,
      episodes: options.episodes,
      seed: 1000,
      policy: 'expert',
      out: path.join(workspace, 'takes'),
    };
    const plan: LaunchPlan = {
      attemptId: 'bridge-lab',
      argv: rolloutArgv(request),
      cwd: options.repoRoot,
      configFile: simScripts(simRoots({ packaged: false, resourcesPath: '', cwd: options.repoRoot })).rollout,
    };

    /**
     * Ready rather than loaded: a `did-finish-load` attached after the load starts waits forever
     * on a small local page, and a subscription installed before the preload exists sees nothing.
     */
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const state = await options.view.webContents.executeJavaScript('document.readyState').catch(() => 'loading');
      if (state === 'complete' && (await options.view.webContents.executeJavaScript('typeof window.kepler')).valueOf() === 'object') break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }

    /** The panel's own subscription, through the preload a station uses. */
    await options.view.webContents.executeJavaScript(`
      window.__keplerBridge = [];
      window.kepler.onAttemptEvent((event) => { window.__keplerBridge.push(event); });
      'subscribed'
    `);

    const started = Date.now();
    options.submit(plan);
    let record = options.read(plan.attemptId);
    while (record.state === 'starting' || record.state === 'running') {
      await new Promise((resolve) => setTimeout(resolve, 50));
      record = options.read(plan.attemptId);
    }

    /** Events cross the boundary on their own schedule; give the page a beat to settle. */
    const events = (await options.view.webContents.executeJavaScript('window.__keplerBridge')) as AttemptEventView[];
    const kinds = events.map((entry) => {
      const parsed = entry.event as { kind?: unknown } | null;
      return parsed !== null && typeof parsed === 'object' && typeof parsed.kind === 'string' ? parsed.kind : 'line';
    });
    return {
      received: events.length,
      kinds,
      attemptIds: [...new Set(events.map((entry) => entry.attemptId))],
      state: record.state,
      exitCode: record.exitCode,
      load: os.loadavg(),
      verbatimTakes: events.filter((entry) => {
        const parsed = entry.event as { success?: unknown; coverage?: unknown } | null;
        return parsed !== null && typeof parsed === 'object' && typeof parsed.success === 'boolean' && typeof parsed.coverage === 'number';
      }).length,
      windowReceiveMs: events.length === 0 ? null : Date.now() - started,
    };
  } finally {
    await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
  }
}
