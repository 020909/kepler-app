/**
 * The consent surface's channels.
 *
 * Four calls and no more: what is in force, the bytes that would leave, the grant, and the withdrawal.
 * A grant is a channel of its own rather than a field on a settings write, because consent is an event
 * with a time and a class — and because a settings toggle is not a consent: it can be inherited,
 * defaulted and forgotten, while this has to be asked for by a person looking at their own data.
 */
import type { IpcMain } from 'electron';
import type { PayloadClass, ProjectPolicy } from '../../shared/ai.ts';
import type { ConsentGrantRequest, ConsentPreview, ConsentStateView } from '../../shared/consent.ts';
import { SECRET_REFUSAL, coversSentence } from '../../shared/consent.ts';
import type { AgentTool as OperationAgentTool } from '../operation/tools.ts';
import type { ConsentBook } from '../ai/consent.ts';
import { classifyPayload } from '../ai/classify.ts';
import { previewTurn } from '../agent/preview.ts';
import { gatewayTools } from '../operation/provider.ts';
import type { TranscriptStore } from '../transcript/index.ts';

export const CONSENT_STATE = 'kepler:consent:state';

export const CONSENT_PREVIEW = 'kepler:consent:preview';

export const CONSENT_GRANT = 'kepler:consent:grant';

export const CONSENT_WITHDRAW = 'kepler:consent:withdraw';

/** The run id consent rows are written under, so the record keeps them beside every other row. */
export const CONSENT_RUN = 'consent';

export interface ConsentIpcOptions {
  readonly book: ConsentBook;
  /** The transcript every row lands in. Consent rows carry no run of their own, so they get this one. */
  readonly transcript: Pick<TranscriptStore, 'append'>;
  /** The ceiling the project declares before any grant: the agent's own setting. */
  readonly declared: () => PayloadClass;
  /** The policy runs use, before the grant raises it. */
  readonly policy: () => ProjectPolicy;
  /** The tools a preview advertises, so the preview describes the request this build would send. */
  readonly tools: () => readonly OperationAgentTool[];
  /** The provider a turn would go to, when one is configured. */
  readonly provider: () => { readonly model: string; readonly kind: 'anthropic' | 'openai' | 'local'; readonly baseUrl: string } | null;
}

function stateView(options: ConsentIpcOptions): ConsentStateView {
  const state = options.book.read();
  const declared = options.declared();
  return {
    granted: state.granted,
    at: state.at,
    events: state.events,
    declared,
    ceiling: options.book.effective(declared),
  };
}

export function registerConsentIpc(ipcMain: IpcMain, options: ConsentIpcOptions): void {
  ipcMain.handle(CONSENT_STATE, (): ConsentStateView => stateView(options));

  ipcMain.handle(CONSENT_PREVIEW, (): ConsentPreview => {
    /** The preview names the tools the request advertises, in the provider's own shape. */
    const tools = gatewayTools(options.tools().map((one) => one.spec));
    const preview = previewTurn({ provider: options.provider(), tools });
    const classified = classifyPayload(preview.body);
    const declared = options.book.effective(options.declared());
    /**
     * What a person would be granting is the class *above* what is already permitted, named. A preview
     * that said "some data" would be a preview nobody could refuse knowingly.
     */
    const needs: PayloadClass = classified.classification;
    return {
      body: preview.body,
      classification: classified.classification,
      found: classified.found,
      destination: preview.destination,
      covers: classified.classification === 'secret' ? SECRET_REFUSAL : coversSentence(needs),
      sentence:
        classified.classification === 'secret'
          ? SECRET_REFUSAL
          : `this turn is ${classified.classification} and this project permits ${declared}`,
    };
  });

  ipcMain.handle(CONSENT_GRANT, (_event, request: ConsentGrantRequest): ConsentStateView => {
    const klass = request?.class;
    options.book.grant(klass, coversSentence(klass));
    options.transcript.append({
      runId: CONSENT_RUN,
      kind: 'consent',
      say: `consent granted for ${klass} payloads: ${coversSentence(klass)}`,
      data: { granted: true, class: klass, ceiling: options.book.effective(options.declared()) },
    });
    return stateView(options);
  });

  ipcMain.handle(CONSENT_WITHDRAW, (): ConsentStateView => {
    const withdrawn = options.book.withdraw();
    options.transcript.append({
      runId: CONSENT_RUN,
      kind: 'consent',
      say: `consent withdrawn: the ceiling is back to ${options.book.effective(options.declared())}`,
      data: { granted: false, class: withdrawn.granted, ceiling: options.book.effective(options.declared()) },
    });
    return stateView(options);
  });
}
