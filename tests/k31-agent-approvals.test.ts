/**
 * K31 (M5): an acting call waits for the person, unless they chose automatic.
 */
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ProjectPolicy } from '../src/shared/ai.ts';
import { askLine } from '../src/main/ipc/operation-agent.ts';
import { NEEDS_APPROVAL } from '../src/main/operation/context.ts';
import { ScriptedProvider } from '../src/main/operation/provider.ts';
import { startOperationRun, type OperationAsk } from '../src/main/operation/runtime.ts';
import { tool } from '../src/main/operation/tools.ts';
import { TranscriptStore } from '../src/main/transcript/index.ts';

const POLICY: ProjectPolicy = { ceiling: 'raw', providers: [], model: '', baseUrl: null, dailyTokens: 0 };

function testModelTool(calls: string[]) {
  return tool({
    name: 'test_model',
    description: 'test',
    channel: 'x',
    surface: 'x',
    properties: { model: { type: 'string', description: 'm' }, benchmark: { type: 'string', description: 'b' } },
    required: ['model', 'benchmark'],
    call: async () => {
      calls.push('ran');
      return { id: 'abc', line: 'Queued' };
    },
    unexpected: () => 'failed',
  });
}

async function run(approvals: 'ask' | 'auto', answer: boolean | null) {
  const calls: string[] = [];
  const asked: OperationAsk[] = [];
  const provider = new ScriptedProvider([
    { text: '', toolCalls: [{ id: 'c1', name: 'test_model', arguments: { model: 'lerobot/diffusion_pusht', benchmark: 'pusht' } }] },
    { text: 'Done.', toolCalls: [] },
  ]);
  const started = startOperationRun(
    { prompt: 'test diffusion on pusht', root: null, approvals },
    {
      provider,
      tools: [testModelTool(calls)],
      transcript: new TranscriptStore(path.join(await mkdtemp(path.join(tmpdir(), 'kepler-approve-')), 'kepler.db')),
      policy: POLICY,
      ...(answer === null
        ? {}
        : {
            approve: async (ask: OperationAsk) => {
              asked.push(ask);
              return answer;
            },
          }),
    },
  );
  const done = await started.done;
  return { calls, asked, done };
}

describe('approvals before acting tools (K31, M5)', () => {
  it('asks before test_model and runs it on yes', async () => {
    const { calls, asked } = await run('ask', true);
    expect(asked.map((one) => one.tool)).toEqual(['test_model']);
    expect(calls).toEqual(['ran']);
  });

  it('does not run it on no, and tells the model why', async () => {
    const { calls, asked, done } = await run('ask', false);
    expect(asked).toHaveLength(1);
    expect(calls).toEqual([]);
    expect(JSON.stringify(done.entries)).toMatch(/the person declined `test_model`/);
  });

  it('runs without asking when approvals are automatic', async () => {
    const { calls, asked } = await run('auto', false);
    expect(asked).toEqual([]);
    expect(calls).toEqual(['ran']);
  });

  it('leaves proposals and commands to their own panes', () => {
    expect(NEEDS_APPROVAL.has('test_model')).toBe(true);
    expect(NEEDS_APPROVAL.has('propose_edit')).toBe(false);
    expect(NEEDS_APPROVAL.has('run_command')).toBe(false);
  });

  it('says what will happen in one line, with the GPU time when it is measured', () => {
    expect(askLine('test_model', { model: 'lerobot/diffusion_pusht', benchmark: 'pusht' })).toMatch(/^Test lerobot\/diffusion_pusht on .+ on Kaggle · (about \d+ free GPU min|GPU time not measured yet)$/);
    expect(askLine('fine_tune_and_test', { model: 'lerobot/smolvla_base', benchmark: 'libero-spatial' })).toMatch(/^Fine-tune lerobot\/smolvla_base on /);
  });
});
