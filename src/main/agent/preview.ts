/**
 * The bytes a person is shown before they consent.
 *
 * Built by the same wire builder the gateway uses for a real turn, with a representative prompt and the
 * catalogue this build actually offers — so the preview is not a description of what would leave, it is
 * the body that would leave, and the classifier's answer about it is the answer it would give on the
 * day. A preview assembled by hand would drift from the request, and the drift would be invisible until
 * somebody's data crossed in a form they never saw.
 */
import type { AgentMessage, AgentTool, CompleteOptions, ProviderSelection } from '../../shared/agent.ts';
import { DEFAULT_BASE_URL } from '../../shared/agent.ts';
import { buildOpenAiRequest } from './wire/openai.ts';

/** The prompt a preview is built around: one ordinary sentence about the work. */
export const PREVIEW_PROMPT = 'what failed in episode 88, and what did the policy do differently from the baseline?';

/** The instructions a turn carries, which travel on every request and are the product's, not the person's. */
export const PREVIEW_SYSTEM = [
  'You are the agent inside Kepler, an application for robot learning engineers.',
  'Answer in short, plain sentences. When you are unsure, say which fact you would need.',
].join(' ');

export interface PreviewTurnOptions {
  /** The provider a turn would be sent to, when one is configured. */
  readonly provider: ProviderSelection | null;
  /** The tools the request advertises, if the surface offers any. */
  readonly tools: readonly AgentTool[];
}

export interface PreviewTurn {
  /** The exact body, as the provider would receive it. */
  readonly body: string;
  /** Where it would go. */
  readonly destination: string;
}

/** The stand-in selection a preview uses when nothing is configured yet: the shape, not the address. */
function previewProvider(configured: ProviderSelection | null): ProviderSelection {
  return (
    configured ?? {
      kind: 'openai',
      model: 'the model you configure',
      baseUrl: DEFAULT_BASE_URL.openai,
    }
  );
}

export function previewTurn(options: PreviewTurnOptions): PreviewTurn {
  const provider = previewProvider(options.provider);
  const messages: AgentMessage[] = [
    { role: 'system', content: PREVIEW_SYSTEM },
    { role: 'user', content: PREVIEW_PROMPT },
  ];
  const call: CompleteOptions = { maxTokens: 900 };
  const wire = buildOpenAiRequest(provider, messages, options.tools, call, false);
  return { body: wire.body, destination: hostOf(provider.baseUrl) ?? provider.baseUrl };
}

function hostOf(url: string | null): string | null {
  if (url === null) return null;
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
