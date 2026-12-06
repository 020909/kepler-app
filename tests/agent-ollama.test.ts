// @vitest-environment node
/**
 * The local-model probe: three answers, and the sentences that keep them apart.
 *
 * No socket is opened here. Every case injects the fetch, so "a server that is running", "a port
 * nobody is listening on" and "a server that never answers" are three ordinary values rather than
 * three machines.
 */
import { describe, expect, it } from 'vitest';
import { OLLAMA_PROBE_TIMEOUT_MS, probeOllama } from '../src/main/agent/ollama.ts';

function reply(body: unknown, init: { ok?: boolean; status?: number } = {}): Response {
  return {
    ok: init.ok ?? true,
    status: init.status ?? 200,
    json: async () => body,
  } as unknown as Response;
}

describe('probing the local model server', () => {
  it('finds the models a running server has, sorted by name', async () => {
    const seen: { url: string; redirect: RequestRedirect | undefined }[] = [];
    const answer = await probeOllama({
      fetchImpl: (async (url: string, init?: RequestInit) => {
        seen.push({ url, redirect: init?.redirect });
        return reply({
          models: [
            { name: 'qwen2.5:7b', size: 4_700_000_000, modified_at: '2026-02-01T10:00:00Z' },
            { name: 'llama3.2:3b', size: 2_000_000_000 },
          ],
        });
      }) as unknown as typeof fetch,
    });

    expect(seen).toEqual([{ url: 'http://127.0.0.1:11434/api/tags', redirect: 'error' }]);
    expect(answer.state).toBe('detected');
    if (answer.state !== 'detected') return;
    expect(answer.models.map((model) => model.name)).toEqual(['llama3.2:3b', 'qwen2.5:7b']);
    expect(answer.models[0]).toEqual({ name: 'llama3.2:3b', sizeBytes: 2_000_000_000, modifiedAt: null });
    expect(answer.models[1]).toEqual({
      name: 'qwen2.5:7b',
      sizeBytes: 4_700_000_000,
      modifiedAt: '2026-02-01T10:00:00Z',
    });
    expect(answer.sentence).toContain('llama3.2:3b');
    expect(answer.sentence).toContain('qwen2.5:7b');
    expect(answer.sentence).toContain('Nothing leaves this machine');
  });

  it('reports absent, with the command that starts one, when nothing answers', async () => {
    const answer = await probeOllama({
      fetchImpl: (async () => {
        throw new TypeError('fetch failed');
      }) as unknown as typeof fetch,
    });

    expect(answer.state).toBe('absent');
    expect(answer.sentence).toContain('nothing answered at http://127.0.0.1:11434/api/tags');
    expect(answer.sentence).toContain('ollama serve');
  });

  it('reports unreadable when something other than Ollama answers', async () => {
    const html = await probeOllama({
      fetchImpl: (async () => reply('<html><body>hello</body></html>')) as unknown as typeof fetch,
    });
    expect(html.state).toBe('unreadable');
    expect(html.sentence).toContain('was not Ollama');
    expect(html.sentence).not.toContain('ollama serve');

    const failing = await probeOllama({
      fetchImpl: (async () => reply({ models: [] }, { ok: false, status: 500 })) as unknown as typeof fetch,
    });
    expect(failing.state).toBe('unreadable');
    expect(failing.sentence).toContain('HTTP 500');
  });

  it('gives up on a server that never answers, and says nothing answered', async () => {
    const started = Date.now();
    const answer = await probeOllama({
      timeoutMs: 40,
      fetchImpl: (() => new Promise<Response>(() => undefined)) as unknown as typeof fetch,
    });
    const took = Date.now() - started;

    expect(answer.state).toBe('absent');
    expect(took).toBeGreaterThanOrEqual(35);
    expect(took).toBeLessThan(1_000);
  });

  it('ignores a model with no name rather than counting it', async () => {
    const answer = await probeOllama({
      fetchImpl: (async () =>
        reply({ models: [{ name: 'llama3.2:3b' }, { size: 10 }, { name: '   ' }, 'not-an-object'] })) as unknown as typeof fetch,
    });
    expect(answer.state).toBe('detected');
    if (answer.state !== 'detected') return;
    expect(answer.models.map((model) => model.name)).toEqual(['llama3.2:3b']);
  });

  it('treats an empty model list as absent, not detected', async () => {
    const answer = await probeOllama({
      fetchImpl: (async () => reply({ models: [] })) as unknown as typeof fetch,
    });
    expect(answer.state).toBe('absent');
    expect(answer.sentence).toContain('no models yet');
    expect(answer.sentence).toContain('ollama pull');
  });

  it('does not double the slash when the address already ends in one', async () => {
    let called = '';
    await probeOllama({
      baseUrl: 'http://127.0.0.1:11434/',
      fetchImpl: (async (url: string) => {
        called = url;
        return reply({ models: [{ name: 'llama3.2:3b' }] });
      }) as unknown as typeof fetch,
    });
    expect(called).toBe('http://127.0.0.1:11434/api/tags');
  });

  it('waits 1500 ms by default, which is a wizard step rather than a hang', () => {
    expect(OLLAMA_PROBE_TIMEOUT_MS).toBe(1500);
  });
});
