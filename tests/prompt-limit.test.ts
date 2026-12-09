import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { IpcMain } from 'electron';
import { describe, expect, it } from 'vitest';
import type { ProjectPolicy } from '../src/shared/ai.ts';
import { PROMPT_MAX_CHARS, PROMPT_TOO_LONG, promptTooLong } from '../src/shared/prompt-limit.ts';
import { OPERATION_INVESTIGATE, OPERATION_RUN, registerOperationIpc } from '../src/main/ipc/operation-agent.ts';
import { ScriptedProvider } from '../src/main/operation/provider.ts';
import { startOperationRun } from '../src/main/operation/runtime.ts';
import { TranscriptStore } from '../src/main/transcript/index.ts';

const POLICY: ProjectPolicy = { ceiling: 'raw', providers: [], model: '', baseUrl: null, dailyTokens: 0 };
const huge = 'x'.repeat(PROMPT_MAX_CHARS + 1);

async function store(): Promise<TranscriptStore> {
  return new TranscriptStore(path.join(await mkdtemp(path.join(tmpdir(), 'kepler-prompt-limit-')), 'kepler.db'));
}

describe('the prompt limit', () => {
  it('allows exactly 32,000 characters and refuses one more', () => {
    expect(PROMPT_MAX_CHARS).toBe(32_000);
    expect(promptTooLong('x'.repeat(PROMPT_MAX_CHARS))).toBe(false);
    expect(promptTooLong(huge)).toBe(true);
    expect(PROMPT_TOO_LONG).toBe('Keep prompts under 32,000 characters; attach large files by path instead.');
  });

  it('refuses an oversized prompt when a run starts, before anything is recorded', async () => {
    const transcript = await store();
    const provider = new ScriptedProvider([{ text: 'should never be asked', toolCalls: [] }]);
    expect(() => startOperationRun({ prompt: huge, root: null }, { provider, tools: [], transcript, policy: POLICY })).toThrow(PROMPT_TOO_LONG);
  });

  it('refuses an oversized prompt at the IPC handler for a run and for an investigation', async () => {
    const handlers = new Map<string, (...args: unknown[]) => unknown>();
    const ipcMain = { handle: (channel: string, fn: (...args: unknown[]) => unknown) => handlers.set(channel, fn) } as unknown as IpcMain;
    registerOperationIpc(ipcMain, { transcript: await store(), tools: [], policy: POLICY });
    const event = { sender: { send: () => undefined, isDestroyed: () => false } };
    await expect(Promise.resolve().then(() => handlers.get(OPERATION_RUN)!(event, { prompt: huge }))).rejects.toThrow(PROMPT_TOO_LONG);
    await expect(
      Promise.resolve().then(() => handlers.get(OPERATION_INVESTIGATE)!(event, { prompt: huge, roles: ['data-curator'] })),
    ).rejects.toThrow(PROMPT_TOO_LONG);
  });
});
