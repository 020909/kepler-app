/**
 * The agent's service: settings, keys and one turn, as the channels call them.
 *
 * The renderer holds the conversation; this module holds no thread. A turn is a request with the
 * history the surface kept, and every way it can end is a value — `{ok: true, result}` or
 * `{ok: false, refusal}` — so nothing throws across the bridge and no sentence is lost to Electron's
 * "Error invoking remote method" wrapper.
 */
import type {
  AgentMessage,
  AgentProviderWrite,
  AgentRefusalView,
  AgentStatus,
  AgentTurnRequest,
  AgentTurnResult,
  ProviderKind,
} from '../../shared/agent.ts';
import { endpointRefusal, isProviderKind } from '../../shared/agent.ts';
import type { Ledger } from '../ai/ledger.ts';
import { AgentRefusal, complete, sessionMeter, streamComplete, type TurnOptions } from './gateway.ts';
import type { ConsentBook } from '../ai/consent.ts';
import { forgetProviderKey, keyStorage, saveProviderKey } from './keys.ts';
import { agentStatus, clearProvider, readSettings, writeProvider } from './settings.ts';

/**
 * The agent's own instructions, which are about Kepler rather than about being helpful.
 *
 * It is deliberately short. The product's safety is in the typed proposals and the ledger beneath this
 * text; a long prompt would be an attempt to make prose safe by asking politely, which is the thing
 * this build does not do.
 */
export const SYSTEM_PROMPT = [
  'You are the agent inside Kepler, an application for robot learning engineers.',
  'Answer in short, plain sentences. When you are unsure, say which fact you would need.',
  'Every request you receive is recorded with its size and the host it went to; nothing you say changes that.',
].join(' ');

export interface AgentServiceOptions {
  readonly profile: string;
  readonly ledger: Ledger;
  /**
   * What the person has agreed may leave this machine. A turn is held to the declaration raised by a
   * live grant and no further, so withdrawing it restores the refusal on the very next turn.
   */
  readonly consent?: ConsentBook;
}

export interface AgentService {
  status(): Promise<AgentStatus>;
  configure(write: AgentProviderWrite): Promise<AgentStatus>;
  saveKey(kind: ProviderKind, key: string): Promise<AgentStatus>;
  forgetKey(kind: ProviderKind): Promise<AgentStatus>;
  clear(): Promise<AgentStatus>;
  turn(request: AgentTurnRequest & { readonly turnId?: string }, onDelta?: (delta: string) => void): Promise<AgentTurnResult>;
}

function refusalOf(error: unknown): AgentRefusalView | null {
  if (error instanceof AgentRefusal) return error.view();
  return null;
}

export function createAgentService(options: AgentServiceOptions): AgentService {
  const { profile, ledger, consent } = options;

  const status = async (): Promise<AgentStatus> => agentStatus(readSettings(profile), sessionMeter());

  return {
    status,

    async configure(write: AgentProviderWrite): Promise<AgentStatus> {
      writeProvider(profile, write);
      return status();
    },

    async saveKey(kind: ProviderKind, key: string): Promise<AgentStatus> {
      if (!isProviderKind(kind)) throw new Error(`"${String(kind)}" is not a provider this build speaks`);
      await saveProviderKey(kind, key);
      return status();
    },

    async forgetKey(kind: ProviderKind): Promise<AgentStatus> {
      if (!isProviderKind(kind)) throw new Error(`"${String(kind)}" is not a provider this build speaks`);
      await forgetProviderKey(kind);
      return status();
    },

    async clear(): Promise<AgentStatus> {
      clearProvider(profile);
      return status();
    },

    async turn(request, onDelta): Promise<AgentTurnResult> {
      const prompt = typeof request?.prompt === 'string' ? request.prompt : '';
      if (prompt.trim() === '') {
        return { ok: false, refusal: { code: 'bad-request', sentence: 'an empty prompt is not a turn; type something and the request will name it' } };
      }
      const read = readSettings(profile);
      const current = await agentStatus(read, sessionMeter());
      if (current.provider === null) {
        return { ok: false, refusal: { code: 'unconfigured', sentence: current.sentence } };
      }
      if (current.state === 'no-key') {
        return { ok: false, refusal: { code: 'no-key', sentence: current.sentence } };
      }
      const insecure = endpointRefusal(current.provider.baseUrl);
      if (insecure !== null) {
        return { ok: false, refusal: { code: 'insecure-endpoint', sentence: insecure } };
      }

      const history = Array.isArray(request.history) ? request.history : [];
      const messages: AgentMessage[] = [
        { role: 'system', content: SYSTEM_PROMPT },
        ...history.filter((message) => message.role !== 'system'),
        { role: 'user', content: prompt },
      ];
      const turn: TurnOptions = {
        provider: current.provider,
        messages,
        ceiling: consent === undefined ? read.settings.ceiling : consent.effective(read.settings.ceiling),
        storage: keyStorage().location,
        sessionTokenCap: read.settings.sessionTokenCap,
        ...(typeof request.maxTokens === 'number' ? { maxTokens: request.maxTokens } : {}),
      };

      try {
        const result =
          onDelta === undefined
            ? await complete(turn, { ledger })
            : await streamComplete(turn, { ledger }, onDelta);
        return { ok: true, result };
      } catch (error) {
        const refusal = refusalOf(error);
        if (refusal !== null) return { ok: false, refusal };
        return {
          ok: false,
          refusal: {
            code: 'unreachable',
            sentence: `the turn ended on something this build did not expect: ${String((error as Error).message ?? error)}`,
          },
        };
      }
    },
  };
}
