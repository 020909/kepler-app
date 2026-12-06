/**
 * K31: a result as Markdown for a pull request or a chat thread: the verdict first, both models with
 * their intervals, the paired difference, per-task counts, and how to check it.
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AttemptBook } from '../src/main/attempts/index.ts';
import { KaggleModelTests } from '../src/main/model-test/kaggle-eval.ts';
import { readKernelSources } from '../src/main/model-test/kernel.ts';
import { reportMarkdown, reportStandaloneHtml } from '../src/main/model-test/report.ts';
import { readExamples } from '../src/main/model-test/examples.ts';

const ROOT = path.join(__dirname, '..');

function service() {
  const folder = mkdtempSync(path.join(tmpdir(), 'kepler-report-'));
  let tick = 0;
  return new KaggleModelTests({
    storeFile: path.join(folder, 'model-tests.json'),
    book: new AttemptBook({ file: path.join(folder, 'attempts.db') }),
    username: async () => 'nobody',
    driverFor: () => {
      throw new Error('no Kaggle here');
    },
    inspect: () => {
      throw new Error('no Hub here');
    },
    sources: () => readKernelSources(path.join(ROOT, 'sim')),
    outputRoot: () => path.join(folder, 'out'),
    now: () => new Date(Date.UTC(2026, 11, 5, 7, 0, 0) + 61_000 * tick++),
  });
}

const trials = (rate: number, salt: string, tasks: readonly string[] = ['pick-cube', 'stack-cube']) =>
  tasks.flatMap((task) =>
    Array.from({ length: 20 }, (_, i) => {
      let h = 2166136261;
      for (const c of `${salt}-${task}-${String(i)}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
      return { task, seed: 1000 + i, success: ((h >>> 0) % 1000) / 1000 < rate };
    }),
  );

describe('the Markdown report', () => {
  it('writes one run: rate, interval clustered by task, per-task table, how to check it', async () => {
    const tasks = ['pick-cube', 'stack-cube', 'open-drawer', 'pour-cup'];
    const run = await service().recordReal({ modelName: 'step 20000', taskSet: 'cubes', seed: 1000, trials: trials(0.6, 'one', tasks) });
    const markdown = await reportMarkdown(run);
    expect(markdown).toMatch(/^### step 20000: \d+% on cubes \(real robot\)$/m);
    expect(markdown).toMatch(/\*\*\d+%\*\* success \(95% interval \d+%–\d+%\), \d+ of 80 episodes/);
    expect(markdown).toContain('| pick-cube | ');
    expect(markdown).toContain('clustered by task (4 tasks)');
    /** Two tasks are too few to cluster, and the report says so rather than claiming it did. */
    const two = await reportMarkdown(await service().recordReal({ modelName: 'x', taskSet: 'cubes', seed: 1000, trials: trials(0.6, 'two') }));
    expect(two).toContain('2 tasks are too few to cluster');
    expect(markdown).toContain(`- Result folder: \`${run.folder!}\``);
    expect(markdown).toContain('- Not signed');
  });

  it('writes two runs compared on the same starts, verdict first', async () => {
    const tests = service();
    const old = await tests.recordReal({ modelName: 'step 10000', taskSet: 'cubes', seed: 1000, trials: trials(0.25, 'old') });
    const next = await tests.recordReal({ modelName: 'step 20000', taskSet: 'cubes', seed: 1000, trials: trials(0.85, 'new') });
    const markdown = await reportMarkdown(next, old);
    const lines = markdown.split('\n');
    expect(lines[0]).toMatch(/^### /);
    expect(markdown).toContain('40 paired episodes');
    expect(markdown).toMatch(/\| step 10000 \| \*\*\d+%\*\* \| \d+%–\d+% \| \d+ of 40 \|/);
    expect(markdown).toMatch(/Difference: \*\*\+\d+ points\*\*/);
    expect(markdown).toContain('| Task | step 10000 | step 20000 |');
    expect(markdown).toContain("Tango's interval");
  });

  it("reports a shipped comparison example, and refuses a test that hasn't finished", async () => {
    const example = (await readExamples(ROOT)).find((one) => one.compareWith !== null);
    if (example !== undefined) {
      const markdown = await reportMarkdown(example);
      expect(markdown).toMatch(/paired episodes/);
    }
    const run = await service().recordReal({ modelName: 'x', taskSet: 'cubes', seed: 1000, trials: trials(0.5, 'x') });
    await expect(reportMarkdown({ ...run, state: 'running' })).rejects.toThrow(/Only a finished test/);
  });
});

describe('the standalone HTML report', () => {
  it('is self-contained, escaped, and carries the paired comparison', async () => {
    const tests = service();
    const old = await tests.recordReal({ modelName: 'step 10000', taskSet: 'cubes', seed: 1000, trials: trials(0.3, 'html-old') });
    const next = await tests.recordReal({ modelName: '<script>alert(1)</script>', taskSet: 'cubes', seed: 1000, trials: trials(0.8, 'html-new') });
    const html = await reportStandaloneHtml(next, old);
    expect(html).toMatch(/^<!doctype html>/);
    expect(html).toContain('<style>');
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/https?:\/\//);
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('Comparison');
    expect(html).toMatch(/over \d+ paired episodes/);
    expect(html).toContain('step 10000</strong> scored');
    expect(html).not.toMatch(/\d+ of \d+ paired episodes/);
  });
});

describe('where a result came from', () => {
  it('names the robot, an import, a CI gate input and the runners plainly', async () => {
    const { ranWhere } = await import('../src/shared/model-test.ts');
    const base = { id: 'mt-1', request: { runner: 'local' as const, host: null, benchmark: 'pusht' }, revisions: ['046fc28'] };
    expect(ranWhere(base)).toBe('this machine');
    expect(ranWhere({ ...base, request: { ...base.request, runner: 'kaggle' as const } })).toBe('Kaggle T4');
    expect(ranWhere({ ...base, request: { ...base.request, runner: 'ssh' as const, host: 'lab-gpu' } })).toBe('lab-gpu');
    expect(ranWhere({ ...base, request: { ...base.request, benchmark: 'real:cubes' } })).toBe('Real robot');
    expect(ranWhere({ ...base, id: 'rw-20261205' })).toBe('Imported');
    expect(ranWhere({ ...base, id: 'ci-candidate' })).toBe('Imported');
    expect(ranWhere({ ...base, request: { ...base.request, benchmark: 'arena:lift' } })).toBe('Imported');
  });

  it('does not say a real-robot result ran on this machine', async () => {
    const run = await service().recordReal({ modelName: 'step 20000', taskSet: 'cubes', seed: 1000, trials: trials(0.6, 'where') });
    const markdown = await reportMarkdown(run);
    expect(markdown).toContain('Scored by an operator on the real robot.');
    expect(markdown).not.toContain('this machine');
  });
});
