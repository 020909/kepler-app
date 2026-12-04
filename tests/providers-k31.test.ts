// @vitest-environment node
/** K31 (M5): OpenRouter, Gemini and LM Studio, on the OpenAI-shaped wire. */
import { describe, expect, it } from 'vitest';
import { completionsUrl } from '../src/main/agent/wire/openai.ts';
import { DEFAULT_BASE_URL, isCloudProvider, LM_STUDIO_BASE_URL, PROVIDER_KINDS, PROVIDER_LABELS } from '../src/shared/agent.ts';

describe('the added providers', () => {
  it('lists OpenRouter and Gemini as hosted providers with their own labels', () => {
    expect(PROVIDER_KINDS).toEqual(expect.arrayContaining(['openrouter', 'gemini']));
    expect(PROVIDER_LABELS.openrouter).toBe('OpenRouter');
    expect(PROVIDER_LABELS.gemini).toBe('Google Gemini');
    expect(isCloudProvider('openrouter') && isCloudProvider('gemini')).toBe(true);
  });

  it('builds each provider’s chat completions URL from its documented root', () => {
    expect(completionsUrl(DEFAULT_BASE_URL.openrouter)).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(completionsUrl(DEFAULT_BASE_URL.gemini)).toBe('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
    expect(completionsUrl(LM_STUDIO_BASE_URL)).toBe('http://127.0.0.1:1234/v1/chat/completions');
    expect(completionsUrl('https://integrate.api.nvidia.com/v1')).toBe('https://integrate.api.nvidia.com/v1/chat/completions');
  });
});
