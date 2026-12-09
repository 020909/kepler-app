/**
 * The operation surface's channels: what the agent may call, one run at a time, and the record.
 *
 * Five calls and one event stream. A run returns its id at once and then speaks through the stream,
 * because the pane has to show a row as it lands — a call that only reports when the run is over is a
 * progress bar pretending to be an audit.
 *
 * The names say **operation** rather than **agent** on purpose. Two surfaces are being built at once:
 * the code surface owns `kepler:agent:*` and this one owns `kepler:operation:*`, so a person reading
 * the preload can tell which half a channel belongs to without opening the handler.
 *
 * Cancellation is a channel of its own rather than a second request with a different prompt: a person
 * pressing stop is not a person saying something, and the record of a stopped run has to say it was
 * stopped rather than that it ended.
 */
import { randomUUID } from 'node:crypto';
import type { IpcMain } from 'electron';
import type { TranscriptEntry } from '../../shared/code.ts';
import type { OperationCatalogueView, OperationRoleId, OperationRun } from '../../shared/operation.ts';
import { OPERATION_ROLE_IDS } from '../operation/roles.ts';
import { startCoordinatedRun, type StartedCoordinatedRun } from '../operation/coordinator.ts';
import type { ProjectPolicy } from '../../shared/ai.ts';
import type { TranscriptStore } from '../transcript/index.ts';
import type { OperationModel } from '../operation/model.ts';
import type { AgentTool } from '../operation/tools.ts';
import { catalogueView, duplicateToolNames } from '../operation/catalogue.ts';
import { readOperationRun, readOperationRuns, startOperationRun, type StartedOperationRun } from '../operation/runtime.ts';
import { readProjectRules } from '../operation/context.ts';
import { providerRefusal, readOrgPolicy } from '../org/index.ts';
import { benchmarkById, estimateGpuMinutes } from '../../shared/model-test.ts';
import { PROMPT_TOO_LONG, promptTooLong } from '../../shared/prompt-limit.ts';

export const OPERATION_CATALOGUE = 'kepler:operation:catalogue';

export const OPERATION_RUN = 'kepler:operation:run';

/** One investigation, four lanes: the coordinator's own channel, kept apart from a single run. */
export const OPERATION_INVESTIGATE = 'kepler:operation:investigate';

/** A stop aimed at one lane rather than the whole investigation. */
export const OPERATION_CANCEL_LANE = 'kepler:operation:cancel-lane';

export const OPERATION_CANCEL = 'kepler:operation:cancel';

export const OPERATION_READ = 'kepler:operation:read';

export const OPERATION_RUNS = 'kepler:operation:runs';

/** The stream a pane subscribes to: one row per thing the agent said or did. */
export const OPERATION_EVENT = 'kepler:operation:event';

/**
 * Prose as it is written, which is not a row and is saved nowhere.
 *
 * A generation can take half a minute, and a pane that shows nothing for half a minute cannot answer
 * the one question a person watching has — is it working or is it stuck. The row is still written
 * once, when the generation is done, so the record stays one row per thing said.
 */
export const OPERATION_DELTA = 'kepler:operation:delta';

/**
 * Thinking as it is written, in its own channel rather than the prose one.
 *
 * A model that reasons before it answers is silent in prose for the whole of that time, and a pane
 * with one stream for both would either mix a monologue into the answer or show nothing at all. It
 * is labelled where it lands, so nobody reads a thought as something the model claimed.
 */
export const OPERATION_THINKING = 'kepler:operation:thinking';

/** K31 (M5): an acting call waiting for the person, and their answer. */
export const OPERATION_ASK = 'kepler:operation:ask';
export const OPERATION_ANSWER = 'kepler:operation:answer';

/** The one line a person approves: what will happen and, for a Kaggle job, the GPU time it costs. */
export function askLine(tool: string, args: Record<string, unknown>): string {
  const text = (key: string): string => (typeof args[key] === 'string' ? (args[key] as string) : '');
  if (tool === 'test_model' || tool === 'fine_tune_and_test') {
    const benchmark = benchmarkById(text('benchmark'));
    const episodes = typeof args['episodes'] === 'number' ? (args['episodes'] as number) : benchmark === null ? 0 : benchmark.id === 'pusht' ? 50 : 5;
    const models = tool === 'fine_tune_and_test' || text('compare_with') !== '' ? 2 : 1;
    const minutes = benchmark === null ? null : estimateGpuMinutes(benchmark, episodes, models);
    const cost = minutes === null ? 'GPU time not measured yet' : `about ${String(minutes)} free GPU min`;
    const verb = tool === 'test_model' ? `Test ${text('model')}${text('compare_with') === '' ? '' : ` vs ${text('compare_with')}`}` : `Fine-tune ${text('model')}`;
    /** K31: a test on the person's own machine spends no Kaggle time. */
    if (text('host') !== '') return `${verb} on ${benchmark?.title ?? text('benchmark')} on ${text('host')} · no Kaggle time`;
    return `${verb} on ${benchmark?.title ?? text('benchmark')} on Kaggle · ${cost}`;
  }
  if (tool === 'fetch_dataset') return `Download ${text('repo') || text('dataset') || 'a dataset'} from the Hub`;
  if (tool === 'run_experiment') return `Run an experiment: ${text('sentence').slice(0, 80)}`;
  if (tool === 'run_skill') return `Run the skill ${text('skill') || text('id')}`;
  if (tool === 'rehearse_launch') return 'Rehearse a launch on the simulated rig';
  return `Run ${tool}`;
}

export interface OperationIpcOptions {
  /** The record every row lands in, shared with the code surface. */
  readonly transcript: TranscriptStore;
  /** The catalogue, built from the registrars that mount the surfaces it can reach. */
  readonly tools: readonly AgentTool[];
  /**
   * Tools whose list changes while the application runs — an MCP server's approved tools, which a
   * person ticks on and off — read when a catalogue is asked for and again when a run starts. A
   * static array cannot hold them without a restart to notice a checkbox.
   */
  readonly dynamicTools?: () => Promise<readonly AgentTool[]>;
  readonly policy: ProjectPolicy;
  /**
   * What answers this run: a model through the gateway when one is configured, this build's script
   * when none is. Resolved per call rather than held, so a key added while the pane is open changes
   * the next run without a restart — and so the catalogue can say what is answering right now.
   *
   * Omitted by a build with no model path at all: the catalogue names none, and a run records that
   * fact rather than looking idle.
   */
  readonly model?: (request: { readonly root: string | null }) => Promise<OperationModel>;
  readonly limits?: { readonly iterations?: number; readonly callMs?: number; readonly generationMs?: number };
}

/**
 * The tools a catalogue read or a run gets: the registrars' own, plus whatever the dynamic source
 * says exists right now. A dynamic source that throws is treated as offering nothing, because a
 * server discovery failure must not take the whole catalogue with it.
 */
async function toolsNow(options: OperationIpcOptions): Promise<readonly AgentTool[]> {
  if (options.dynamicTools === undefined) return options.tools;
  try {
    return [...options.tools, ...(await options.dynamicTools())];
  } catch {
    return options.tools;
  }
}

export function registerOperationIpc(ipcMain: IpcMain, options: OperationIpcOptions): void {
  const running = new Map<string, StartedOperationRun>();
  const investigations = new Map<string, StartedCoordinatedRun>();
  /** K31 (M5): approvals waiting for the person, by ask id. */
  const asks = new Map<string, (allow: boolean) => void>();

  ipcMain.handle(OPERATION_CATALOGUE, async (): Promise<OperationCatalogueView> => {
    /**
     * Two tools under one name is a shadowed surface, so the catalogue refuses to answer at all
     * rather than presenting a list one of whose rows would never be reachable.
     */
    const catalogueTools = await toolsNow(options);
    const doubled = duplicateToolNames(catalogueTools);
    if (doubled.length > 0) {
      throw new Error(`the catalogue holds ${doubled.join(', ')} twice, so one of them could never be called`);
    }
    const model = options.model === undefined ? null : await options.model({ root: null });
    return catalogueView(
      catalogueTools,
      model === null
        ? null
        : {
            provider: model.scripted ? 'scripted' : `${model.name}/${model.model}`,
            scripted: model.scripted,
            sentence: model.sentence,
          },
      options.policy.ceiling,
    );
  });

  ipcMain.handle(OPERATION_RUN, async (event, request: { readonly prompt?: unknown; readonly root?: unknown; readonly history?: unknown; readonly mode?: unknown; readonly compact?: unknown; readonly rules?: unknown; readonly approvals?: unknown }): Promise<{ readonly id: string }> => {
    const prompt = typeof request?.prompt === 'string' ? request.prompt.trim() : '';
    if (prompt === '') {
      throw new Error('a run needs something to do: give it a sentence to work from');
    }
    if (promptTooLong(prompt)) throw new Error(PROMPT_TOO_LONG);
    const root = typeof request?.root === 'string' && request.root.trim() !== '' ? request.root : null;
    const model = options.model === undefined ? null : await options.model({ root });
    /** The run's id, known to the delta sink before the first chunk can possibly arrive. */
    const holder: { id: string | null } = { id: null };
    /** K31 (M4): the conversation so far, checked and capped; the project's rules; plan or act. */
    const history = Array.isArray(request?.history)
      ? (request.history as unknown[])
          .slice(-50)
          .filter((turn): turn is { prompt: string; answer: string } => typeof (turn as { prompt?: unknown })?.prompt === 'string' && typeof (turn as { answer?: unknown })?.answer === 'string')
          .map((turn) => ({ prompt: turn.prompt.slice(0, 8000), answer: turn.answer.slice(0, 16000) }))
      : [];
    const mode = request?.mode === 'plan' ? 'plan' : 'agent';
    const rules = request?.rules === false ? null : await readProjectRules(root);
    /** K31 (M9): the project's org policy decides which provider and model the agent may use. */
    const org = await readOrgPolicy(root);
    if (model?.provider != null) {
      const refused = providerRefusal(org.policy, { kind: model.provider.name.split('/')[0] ?? '', model: model.provider.model });
      if (refused !== null) throw new Error(`${refused}.`);
    }
    const started = startOperationRun(
      { prompt, root, history, mode, rules, ...(request?.compact === false ? { compact: false } : {}), approvals: request?.approvals === 'auto' ? 'auto' : 'ask' },
      {
        provider: model?.provider ?? null,
        tools: await toolsNow(options),
        transcript: options.transcript,
        policy: options.policy,
        ...(options.limits === undefined ? {} : { limits: options.limits }),
        onEntry: (entry: TranscriptEntry) => {
          if (!event.sender.isDestroyed()) event.sender.send(OPERATION_EVENT, entry);
        },
        onDelta: (text: string) => {
          if (event.sender.isDestroyed()) return;
          event.sender.send(OPERATION_DELTA, { runId: holder.id, text });
        },
        onThinking: (text: string) => {
          if (event.sender.isDestroyed()) return;
          event.sender.send(OPERATION_THINKING, { runId: holder.id, text });
        },
        approve: (ask, signal) =>
          new Promise<boolean>((resolve) => {
            if (event.sender.isDestroyed()) return resolve(false);
            const askId = `${holder.id ?? 'run'}:${ask.callId}`;
            const settle = (allow: boolean): void => {
              asks.delete(askId);
              resolve(allow);
            };
            asks.set(askId, settle);
            signal.addEventListener('abort', () => settle(false), { once: true });
            event.sender.send(OPERATION_ASK, { askId, runId: holder.id, tool: ask.tool, line: askLine(ask.tool, ask.arguments), detail: `${ask.tool}(${JSON.stringify(ask.arguments)})` });
          }),
      },
    );
    holder.id = started.id;
    running.set(started.id, started);
    void started.done.then(() => {
      running.delete(started.id);
    });
    return { id: started.id };
  });

  ipcMain.handle(OPERATION_ANSWER, (_event, raw: { askId?: unknown; allow?: unknown }): boolean => {
    const settle = asks.get(String(raw?.askId ?? ''));
    if (settle === undefined) return false;
    settle(raw?.allow === true);
    return true;
  });

  ipcMain.handle(OPERATION_CANCEL, (_event, id: unknown): { readonly stopped: boolean; readonly sentence: string | null } => {
    const started = running.get(String(id)) ?? investigations.get(String(id));
    if (started === undefined) {
      return { stopped: false, sentence: `no run ${String(id)} is still going, so there was nothing to stop` };
    }
    started.cancel();
    return { stopped: true, sentence: null };
  });

  /**
   * A coordinated investigation: the prompt is the question, the lanes are the jobs.
   *
   * The roles come from the pane and are validated here rather than trusted: an unknown lane would
   * start a child with an empty remit, which reads as a model failure rather than as the bad request
   * it is. The model and the project's rules are resolved exactly as a single run resolves them.
   */
  ipcMain.handle(OPERATION_INVESTIGATE, async (event, request: { readonly prompt?: unknown; readonly root?: unknown; readonly roles?: unknown; readonly parallel?: unknown; readonly history?: unknown; readonly approvals?: unknown }): Promise<{ readonly id: string }> => {
    const prompt = typeof request?.prompt === 'string' ? request.prompt.trim() : '';
    if (prompt === '') throw new Error('an investigation needs something to find out: give it a sentence');
    if (promptTooLong(prompt)) throw new Error(PROMPT_TOO_LONG);
    const roles = Array.isArray(request?.roles)
      ? request.roles.filter((one): one is OperationRoleId => typeof one === 'string' && (OPERATION_ROLE_IDS as readonly string[]).includes(one))
      : [];
    if (roles.length === 0) throw new Error(`an investigation needs a lane from: ${OPERATION_ROLE_IDS.join(', ')}`);
    const root = typeof request?.root === 'string' && request.root.trim() !== '' ? request.root : null;
    const model = options.model === undefined ? null : await options.model({ root });
    const history = Array.isArray(request?.history)
      ? (request.history as unknown[])
          .slice(-50)
          .filter((turn): turn is { prompt: string; answer: string } => typeof (turn as { prompt?: unknown })?.prompt === 'string' && typeof (turn as { answer?: unknown })?.answer === 'string')
          .map((turn) => ({ prompt: turn.prompt.slice(0, 8000), answer: turn.answer.slice(0, 16000) }))
      : [];
    const rules = await readProjectRules(root);
    const org = await readOrgPolicy(root);
    if (model?.provider != null) {
      const refused = providerRefusal(org.policy, { kind: model.provider.name.split('/')[0] ?? '', model: model.provider.model });
      if (refused !== null) throw new Error(`${refused}.`);
    }
    /** The parent id is known before the first lane starts, so an ask can name the investigation. */
    const holder: { id: string | null } = { id: null };
    const started = startCoordinatedRun(
      { prompt, root, roles, parallel: request?.parallel === true, history, rules, approvals: request?.approvals === 'auto' ? 'auto' : 'ask' },
      {
        provider: model?.provider ?? null,
        tools: await toolsNow(options),
        transcript: options.transcript,
        policy: options.policy,
        ...(options.limits === undefined ? {} : { limits: options.limits }),
        onEntry: (entry: TranscriptEntry) => {
          if (!event.sender.isDestroyed()) event.sender.send(OPERATION_EVENT, entry);
        },
        onDelta: (text: string) => {
          if (!event.sender.isDestroyed()) event.sender.send(OPERATION_DELTA, { runId: holder.id, text });
        },
        onThinking: (text: string) => {
          if (!event.sender.isDestroyed()) event.sender.send(OPERATION_THINKING, { runId: holder.id, text });
        },
        approve: (ask, signal) =>
          new Promise<boolean>((resolve) => {
            if (event.sender.isDestroyed()) return resolve(false);
            /** Two lanes can name a call `c1` at the same moment, so the ask id is not the call's. */
            const askId = `investigation:${randomUUID()}`;
            const settle = (allow: boolean): void => {
              asks.delete(askId);
              resolve(allow);
            };
            asks.set(askId, settle);
            signal.addEventListener('abort', () => settle(false), { once: true });
            event.sender.send(OPERATION_ASK, { askId, runId: holder.id, tool: ask.tool, line: askLine(ask.tool, ask.arguments), detail: `${ask.tool}(${JSON.stringify(ask.arguments)})` });
          }),
      },
    );
    holder.id = started.id;
    investigations.set(started.id, started);
    void started.done.then(() => investigations.delete(started.id));
    return { id: started.id };
  });

  ipcMain.handle(OPERATION_CANCEL_LANE, (_event, request: { readonly id?: unknown; readonly index?: unknown }): { readonly stopped: boolean; readonly sentence: string | null } => {
    const investigation = investigations.get(String(request?.id ?? ''));
    const index = typeof request?.index === 'number' ? request.index : -1;
    if (investigation === undefined) return { stopped: false, sentence: `no investigation ${String(request?.id)} is still going` };
    if (!investigation.cancelLane(index)) {
      return { stopped: false, sentence: `lane ${String(index + 1)} is not one this investigation is still running, so there was nothing to stop` };
    }
    return { stopped: true, sentence: null };
  });

  ipcMain.handle(OPERATION_READ, (_event, id: unknown): OperationRun | null =>
    readOperationRun(options.transcript, String(id)),
  );

  ipcMain.handle(OPERATION_RUNS, (_event, limit: unknown): readonly OperationRun[] =>
    readOperationRuns(options.transcript, typeof limit === 'number' && Number.isFinite(limit) ? limit : 20),
  );
}
