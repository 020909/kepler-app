/**
 * Which model answers the operation surface, and the sentence the pane prints about it.
 *
 * Two states, one wire. A provider that is configured and has what it needs runs the loop on the
 * gateway — that is the wire that makes this an agent rather than a recording of one. No provider,
 * which is the state this machine is in with no account and no key, runs the build's own script.
 *
 * The fallback is not a degraded mode: it drives the same loop, the same gate, the same repair
 * policy and the same record, so every surface works on a machine with no key and the difference
 * between the two states is a sentence rather than a crash. What it must never be is *silent* — a
 * scripted run that reads as a model's answer is the one lie this surface could tell, so the run's
 * header row says `scripted`, the catalogue says `scripted`, and the pane prints why.
 */
import { EMPTY_METER } from '../../shared/agent.ts';
import { OPERATION_LIMITS } from '../../shared/operation.ts';
import type { PayloadClass } from '../../shared/ai.ts';
import type { Ledger } from '../ai/ledger.ts';
import { streamComplete } from '../agent/gateway.ts';
import { keyStorage } from '../agent/keys.ts';
import { agentStatus, readSettings } from '../agent/settings.ts';
import { ScriptedProvider, streamingFromGateway, type AgentProvider } from './provider.ts';
import { harnessScript } from './script.ts';

export interface OperationModel {
  readonly provider: AgentProvider;
  /** The provider kind the run's header carries, or `scripted` when this build's script answered. */
  readonly name: string;
  readonly model: string;
  /** True when `provider` is the fixed script. Never inferred from the name; always said. */
  readonly scripted: boolean;
  /** Who is answering, or exactly what to add and where. The pane prints this under the header. */
  readonly sentence: string;
}

export interface OperationModelRequest {
  readonly root: string | null;
  /**
   * The ceiling the run is held to, passed to the gateway so a request is classified at the same bar
   * the loop gates its observations at. Two classes for one run would make the ceiling a decoration.
   */
  readonly ceiling: PayloadClass;
  /**
   * How long one generation may take, which is the loop's own ceiling unless a harness says otherwise.
   *
   * The gateway is told the same number rather than left on its own 60 s default, so one generation
   * has one bound. Left alone, the two defaults agree by coincidence until somebody widens one of
   * them and the socket closes a run the loop still considers live.
   */
  readonly generationMs?: number;
}

export interface OperationModelDeps {
  /** The profile directory the settings and the consent book live in. */
  readonly profile: string;
  readonly ledger: Ledger;
}

export async function resolveOperationModel(request: OperationModelRequest, deps: OperationModelDeps): Promise<OperationModel> {
  const read = readSettings(deps.profile);
  const status = await agentStatus(read, EMPTY_METER);
  const selection = status.provider;

  /**
   * `ready` is the only state that means a turn can be made: `unconfigured` has no provider and
   * `no-key` has one it cannot use. Both fall to the script rather than to a run that fails on its
   * first generation, and `status.sentence` is already the sentence that says what to add and where.
   */
  if (status.state !== 'ready' || selection === null) {
    return {
      provider: new ScriptedProvider(harnessScript(request.root)),
      name: 'scripted',
      model: 'scripted-v1',
      scripted: true,
      sentence: `this run is a script, not a model: a fixed three-call sequence through the real loop, gate and record. ${status.sentence}`,
    };
  }

  const provider = streamingFromGateway(
    { name: selection.kind, model: selection.model },
    (messages, tools, options, onText) =>
      streamComplete(
        {
          provider: selection,
          messages,
          tools,
          ceiling: request.ceiling,
          timeoutMs: request.generationMs ?? OPERATION_LIMITS.generationMs,
          storage: keyStorage().location,
          sessionTokenCap: read.settings.sessionTokenCap,
          signal: options.signal,
        },
        { ledger: deps.ledger },
        onText,
      ),
  );

  return {
    provider,
    name: selection.kind,
    model: selection.model,
    scripted: false,
    sentence: status.sentence,
  };
}
