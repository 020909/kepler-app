// @vitest-environment node
/**
 * The agent's context (K31, M4): project rules, the conversation compacted when it grows, plan mode
 * withholding the acting tools, and `@` mentions expanded into what they point at.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { contextSections, historyMessages, planTools, readProjectRules, RULES_BUDGET } from '../src/main/operation/context.ts';
import { tool } from '../src/main/operation/tools.ts';
import { episodeMention, expandMentions, insertMention, matchMentions, mentionQuery } from '../src/renderer/src/stations/loop/mention.ts';

describe('project rules', () => {
  it('reads AGENTS.md and then .kepler/rules in name order, and nothing when there is none', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'kepler-rules-'));
    expect(await readProjectRules(root)).toBeNull();
    writeFileSync(path.join(root, 'AGENTS.md'), 'Always quote the seed.');
    mkdirSync(path.join(root, '.kepler', 'rules'), { recursive: true });
    writeFileSync(path.join(root, '.kepler', 'rules', 'b.md'), 'Second.');
    writeFileSync(path.join(root, '.kepler', 'rules', 'a.md'), 'First.');
    const rules = (await readProjectRules(root))!;
    expect(rules.indexOf('Always quote the seed.')).toBeLessThan(rules.indexOf('First.'));
    expect(rules.indexOf('First.')).toBeLessThan(rules.indexOf('Second.'));
  });

  it('cuts rules past the budget and says so', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'kepler-rules-'));
    writeFileSync(path.join(root, 'AGENTS.md'), 'x'.repeat(RULES_BUDGET * 2));
    expect(await readProjectRules(root)).toMatch(/were cut here/);
  });
});

describe('the conversation', () => {
  const turn = (i: number, size = 100) => ({ prompt: `question ${i}`, answer: `answer ${i}\n${'y'.repeat(size)}` });

  it('sends short history whole, question then answer', () => {
    const messages = historyMessages([turn(1), turn(2)]);
    expect(messages.map((message) => message.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
    expect(messages[0]?.content).toBe('question 1');
  });

  it('compacts the oldest turns past the budget, keeps the newest two whole, and says it compacted', () => {
    const history = Array.from({ length: 10 }, (_, i) => turn(i + 1, 5000));
    const messages = historyMessages(history, 24_000);
    expect(messages[0]?.content).toMatch(/^Earlier in this conversation \(compacted: \d+ turns/);
    expect(messages.at(-2)?.content).toBe('question 10');
    expect(messages.at(-4)?.content).toBe('question 9');
  });
});

describe('plan mode', () => {
  const make = (name: string) => tool({ name, description: '', channel: 'x', surface: 'x', properties: {}, call: async () => null, unexpected: () => '' });

  it('withholds the tools that act and keeps the ones that read', () => {
    const kept = planTools([make('read_file'), make('propose_edit'), make('test_model'), make('model_test_status'), make('run_command')]).map((one) => one.spec.name);
    expect(kept).toEqual(['read_file', 'model_test_status']);
  });

  it('tells the model this turn is a plan and names what is withheld', () => {
    const text = contextSections({ rules: null, mode: 'plan', withheld: ['test_model'] });
    expect(text).toMatch(/This turn is a plan/);
    expect(text).toMatch(/withheld this turn: test_model/);
  });
});

describe('@ mentions', () => {
  const mentions = [
    { id: 'dataset', title: 'pusht', description: '', context: 'the dataset at /d/pusht' },
    { id: 'test:abc123', title: 'lerobot/smolvla_libero', description: '', context: 'the model test mt-abc123' },
  ];

  it('opens on a trailing @, filters, and inserts the pick', () => {
    expect(mentionQuery('compare @te')).toBe('te');
    expect(mentionQuery('email me@x')).toBeNull();
    expect(matchMentions(mentions, 'te').map((one) => one.id)).toEqual(['test:abc123']);
    expect(insertMention('why did @te', mentions[1]!)).toBe('why did @test:abc123 ');
  });

  it('adds what each used mention points at, and leaves a prompt without mentions alone', () => {
    expect(expandMentions('why did @test:abc123 fail?', mentions)).toBe('why did @test:abc123 fail?\n\nWhat the mentions point at:\n- @test:abc123: the model test mt-abc123');
    expect(expandMentions('no mentions here', mentions)).toBe('no mentions here');
  });

  it('points @episode:N at the open dataset only when N exists', () => {
    expect(episodeMention('episode:3', { root: '/d/pusht', episodes: 10 })?.context).toBe('episode 3 of the dataset at /d/pusht');
    expect(episodeMention('episode:30', { root: '/d/pusht', episodes: 10 })).toBeNull();
  });
});
