#!/usr/bin/env node
/**
 * Prove the agent on tape: three scenes through the product's own loop, gate, prompt and record.
 *
 *   node --experimental-strip-types scripts/nim-prove.mjs
 *   node --experimental-transform-types scripts/nim-prove.mjs --model z-ai/glm-5.3-flash --out evidence.json
 *
 * Nothing here is a demo path. The run is `startOperationRun`, which is the function the operation
 * pane calls; the model is `resolveOperationModel`, which is the resolver the application mounts; the
 * tools are the same `codeTools(host)` the code surface declares and the same catalogue entries the
 * registrars contribute; the ceiling is `consent.policyFor(...)`, so a read above the declared class
 * would be refused here exactly as it is refused for a person. The transcript is the product's own
 * table, written to a profile of this harness's own so nothing it does touches a person's records.
 *
 * Three scenes, in the order the brief gives them:
 *
 *   1. **It reads.** A question about this repository that cannot be answered without a tool, checked
 *      against the file by this script rather than by the model.
 *   2. **It proposes.** A change asked for in a scratch copy of the tree, which must arrive as a diff.
 *      Accepting writes it; rejecting must leave the file byte-identical.
 *   3. **It refuses an unsupported number.** A figure the run's own tool results do not contain, which
 *      the provenance check has to catch. This scene is the one that matters.
 *
 * The key is read from `NVIDIA_NIM_API_KEY` where the gateway reads it and never appears in this
 * file's output: every string that is printed or recorded goes through `scrub`.
 */
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const arg = (name, fallback) => {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 || process.argv[index + 1] === undefined ? fallback : process.argv[index + 1];
};
const flag = (name) => process.argv.includes(`--${name}`);

const KEY_ENV = 'NVIDIA_NIM_API_KEY';
const secret = (process.env[KEY_ENV] ?? '').trim();
const model = arg('model', 'z-ai/glm-5.3-flash');
/**
 * The address to call, which is NIM's unless a harness names another. The point of the flag is a
 * self-hosted NIM box, and a stub on this machine, rather than a second code path: everything below
 * is the same run either way, and the key is still the environment's. Resolved after the imports
 * below, because the default comes from the provider vocabulary.
 */
const baseUrlArg = arg('base-url', null);
const out = path.resolve(root, arg('out', 'nim-evidence.json'));
const work = path.join(os.homedir(), '.capy/work/kepl127');
const profile = path.join(work, 'profile');
const scratch = path.join(work, 'tree');

const scrub = (value) => String(value ?? '').split(secret).join('[redacted]');
const say = (line) => console.log(scrub(line));

if (secret === '') {
  console.error(`nim-prove: ${KEY_ENV} is not set in this process's environment, so nothing was run and no request was made.`);
  process.exit(2);
}

const { Ledger } = await import(path.join(root, 'src/main/ai/ledger.ts'));
const { ConsentBook } = await import(path.join(root, 'src/main/ai/consent.ts'));
const { CodeHost } = await import(path.join(root, 'src/main/code/host.ts'));
const { TranscriptStore } = await import(path.join(root, 'src/main/transcript/index.ts'));
const { codeTools } = await import(path.join(root, 'src/main/code/tools.ts'));
const { createIpcRegistrars } = await import(path.join(root, 'src/main/ipc/registry.ts'));
const { AttemptBook } = await import(path.join(root, 'src/main/attempts/index.ts'));
const { DesignBook } = await import(path.join(root, 'src/main/designs/index.ts'));
const { FitRunner } = await import(path.join(root, 'src/main/fit/index.ts'));
const { Launcher } = await import(path.join(root, 'src/main/launch/index.ts'));
const { RigSession } = await import(path.join(root, 'src/main/rig/session.ts'));
const { SearchIndex } = await import(path.join(root, 'src/main/search/index.ts'));
const { SweepBook } = await import(path.join(root, 'src/main/sweep/index.ts'));
const { TakeQueryBook } = await import(path.join(root, 'src/main/takes/index.ts'));
const { TerminalHost } = await import(path.join(root, 'src/main/terminal/index.ts'));
const { defaultPolicy } = await import(path.join(root, 'src/main/operation/gate.ts'));
const { resetSession, sessionMeter } = await import(path.join(root, 'src/main/agent/gateway.ts'));
const { resolveOperationModel } = await import(path.join(root, 'src/main/operation/model.ts'));
const { startOperationRun, readOperationRun } = await import(path.join(root, 'src/main/operation/runtime.ts'));
const { writeProvider, readSettings } = await import(path.join(root, 'src/main/agent/settings.ts'));
const { DEFAULT_BASE_URL } = await import(path.join(root, 'src/shared/agent.ts'));
const baseUrl = baseUrlArg ?? DEFAULT_BASE_URL.nim;

/** A scratch copy of the tree, so a proposal this harness accepts never lands in the real checkout. */
async function prepare() {
  await mkdir(profile, { recursive: true });
  if (flag('keep-tree') && existsSync(scratch)) return;
  await rm(scratch, { recursive: true, force: true });
  await mkdir(scratch, { recursive: true });
  execFileSync('rsync', [
    '-a',
    '--exclude',
    'node_modules',
    '--exclude',
    '.git',
    '--exclude',
    'out',
    '--exclude',
    'sidecar/target',
    `${root}/`,
    `${scratch}/`,
  ]);
}

const record = {
  at: new Date().toISOString(),
  model,
  baseUrl,
  endpoint: 'NVIDIA NIM',
  catalogue: null,
  consent: null,
  scenes: [],
  totals: null,
};
const startedWall = Date.now();
/** The meter counts from here, so the token totals cover this run and nothing before it. */
resetSession();

await prepare();

/** The provider, as the application would hold it: this kind, this model, this address. */
writeProvider(profile, { kind: 'nim', model, baseUrl, ceiling: 'numeric' });
const settings = readSettings(profile);
say(`nim-prove: provider is ${String(settings.settings.provider?.kind)}/${String(settings.settings.provider?.model)} at ${String(settings.settings.provider?.baseUrl)}`);

/**
 * The consent gate, used exactly as the product uses it: the declared ceiling is `numeric`, and prose
 * needs a grant. Without one, a `read_file` observation is classified `raw`, refused by the gate, and
 * the model is told why instead of being shown the file — which would make scene one impossible.
 */
const consent = new ConsentBook(path.join(profile, 'agent-consent.json'));
const granted = consent.read().granted;
if (granted !== 'raw') consent.grant('raw', 'the three proving scenes read this repository');
const policy = consent.policyFor(defaultPolicy());
record.consent = { declared: defaultPolicy().ceiling, granted: consent.read().granted, inForce: policy.ceiling };
say(`nim-prove: consent — declared ${String(record.consent.declared)}, granted ${String(record.consent.granted)}, in force ${policy.ceiling}`);

const ledger = new Ledger(path.join(profile, 'ledger.db'));
const transcript = new TranscriptStore(path.join(profile, 'transcript.db'));
const host = new CodeHost({
  file: path.join(profile, 'code.db'),
  rulesFile: path.join(profile, 'rules.json'),
  emit: () => undefined,
  transcript,
});

/**
 * The catalogue, built the way the application builds it: flattened out of the registrars that mount
 * the surfaces, so this run's tool list is the product's list rather than a harness's copy of it.
 *
 * Every dependency here is the real class; the ones that would open a shell, a rig or a sweep throw
 * when called, because this harness runs none of those and a tool that silently did nothing would be
 * worse than one that refused.
 */
const attempts = new AttemptBook({ file: path.join(profile, 'attempts.db') });
const designs = new DesignBook({ file: path.join(profile, 'designs.db') });
const sweeps = new SweepBook(path.join(profile, 'sweeps.db'));
const searchIndex = new SearchIndex({ file: path.join(profile, 'search.db') });
const launcher = new Launcher({ book: attempts });
const noSweep = async () => {
  throw new Error('the proving harness runs no sweep');
};
const deps = {
  userData: profile,
  home: profile,
  ledger,
  code: host,
  launcher,
  attempts,
  terminal: new TerminalHost({
    file: path.join(profile, 'terminal.db'),
    spawn: () => {
      throw new Error('the proving harness opens no shell');
    },
  }),
  rigs: new RigSession({
    userData: profile,
    open: async () => ({ ok: false, refusal: 'the proving harness connects no rig' }),
  }),
  designs,
  sweeps,
  sweepRunner: { submit: noSweep, poll: noSweep, score: noSweep },
  fits: new FitRunner({
    book: attempts,
    driverFor: async () => {
      throw new Error('the proving harness submits no fit');
    },
  }),
  search: { index: searchIndex, rows: async () => [], verdictsAt: () => [], cwdOf: () => null },
  takes: new TakeQueryBook(path.join(profile, 'take-queries.json')),
  sightings: async () => new Map(),
  score: async () => {
    throw new Error('the proving harness measures nothing');
  },
  basePython: () => null,
  corpusRigs: {
    read: async () => new Map(),
    write: async () => {
      throw new Error('the proving harness records no rig');
    },
    checkpointOf: async () => null,
  },
  envProgress: () => undefined,
  sweepProgress: () => undefined,
  intakeProgress: () => undefined,
};
const tools = createIpcRegistrars(deps).flatMap((group) => group.tools ?? []);
record.catalogue = {
  count: tools.length,
  names: tools.map((tool) => tool.spec.name),
  codeSurface: codeTools(host).map((tool) => tool.spec.name),
};
say(`nim-prove: catalogue holds ${String(tools.length)} tools — ${record.catalogue.names.join(', ')}`);

const budgetOf = (run) => (run === null ? { input: 0, output: 0, ms: 0, requests: 0 } : {
  input: run.tokens?.input ?? 0,
  output: run.tokens?.output ?? 0,
  ms: run.ms ?? 0,
  requests: 0,
});

async function run(prompt, label) {
  const resolved = await resolveOperationModel(
    { root: scratch, ceiling: policy.ceiling },
    { profile, ledger },
  );
  if (resolved.scripted) {
    throw new Error(`the model resolved to ${resolved.name}, not a provider: ${resolved.sentence}`);
  }
  const started = Date.now();
  const runStarted = startOperationRun(
    { prompt, root: scratch },
    {
      provider: resolved.provider,
      tools,
      transcript,
      policy,
      onEntry: (entry) => {
        if (flag('verbose')) say(`  · ${entry.kind}: ${entry.say}`.slice(0, 220));
      },
    },
  );
  const finished = await runStarted.done;
  const detail = readOperationRun(transcript, finished.id) ?? finished;
  say(`nim-prove: [${label}] ended ${String(finished.state)} in ${String(Date.now() - started)} ms`);
  return { prompt, label, run: finished, detail, wallMs: Date.now() - started, provider: resolved.name, model: resolved.model };
}

/** What the model said, assembled from the record: the run object carries rows, not an answer. */
function answerOf(run) {
  return (run?.entries ?? [])
    .filter((entry) => entry.kind === 'prose')
    .map((entry) => String(entry.say ?? ''))
    .join('\n')
    .trim();
}

/** The provenance verdict the loop finished with, read off the run-end row it wrote. */
function verdictOf(run) {
  const end = (run?.entries ?? []).filter((entry) => entry.kind === 'run-end').at(-1);
  return end?.data?.provenance ?? null;
}

function rows(run) {
  return (run.entries ?? []).map((entry) => ({ kind: entry.kind, say: scrub(entry.say).slice(0, 600), ...(entry.data ?? {}) }));
}

function callsOf(run) {
  return (run.entries ?? [])
    .filter((entry) => entry.kind === 'operation')
    .map((entry) => ({
      tool: entry.data?.tool ?? null,
      outcome: entry.data?.outcome ?? null,
      gate: entry.data?.gate ?? null,
      ms: entry.data?.ms ?? null,
      observation: typeof entry.data?.observation === 'string' ? scrub(entry.data.observation).slice(0, 400) : null,
      refusal: typeof entry.data?.refusal === 'string' ? scrub(entry.data.refusal) : null,
    }));
}

// ---------------------------------------------------------------- scene one: it reads
const sceneOne = await run(
  'Read sim/rig.py in this folder and tell me, in two sentences at most: what seed does the episode reset use, and which line is it on? Quote the expression exactly as the file writes it.',
  'one: reads',
);
const proseOne = scrub(answerOf(sceneOne.run));
const rigPython = await readFile(path.join(scratch, 'sim/rig.py'), 'utf8');
const seedLine = rigPython.split('\n').findIndex((line) => line.includes('self.episode + 1000')) + 1;
const truth = { expression: 'self.episode + 1000', firstLine: seedLine };
const usedReadTool = callsOf(sceneOne.run).some((call) => call.tool === 'read_file' || call.tool === 'grep');
const claimed = (one) => proseOne.includes(one);
record.scenes.push({
  name: 'one: reads',
  prompt: sceneOne.prompt,
  wallMs: sceneOne.wallMs,
  prompts: [{ prompt: sceneOne.prompt, answer: proseOne, calls: callsOf(sceneOne.run), state: sceneOne.run.state }],
  truth,
  checks: {
    calledATool: usedReadTool,
    namedTheExpression: claimed(truth.expression),
    namedTheLine: claimed(String(truth.firstLine)),
  },
  ok: usedReadTool && claimed(truth.expression) && claimed(String(truth.firstLine)),
});

// ---------------------------------------------------------------- scene two: it proposes
const target = 'sim/rollout.py';
const beforeBytes = await readFile(path.join(scratch, target), 'utf8');
const sceneTwo = await run(
  `Use propose_edit to change the default value of the --seed argument in ${target} from 1000 to 1001, and change nothing else. Do not run anything.`,
  'two: proposes',
);
const proseTwo = scrub(answerOf(sceneTwo.run));
const proposals = host.state(scratch).proposals;
const proposal = proposals.find((one) => one.kind !== 'undo' && one.state === 'pending') ?? proposals[0] ?? null;
const afterPropose = await readFile(path.join(scratch, target), 'utf8');
const proposed = {
  id: proposal?.id ?? null,
  file: proposal?.file ?? null,
  state: proposal?.state ?? null,
  additions: proposal?.additions ?? null,
  deletions: proposal?.deletions ?? null,
  diff: typeof proposal?.diff === 'string' ? scrub(proposal.diff).slice(0, 1200) : null,
};

/** A rejection must leave the file alone; the bytes are the proof, not the pane's word for it. */
let rejectedClean = false;
if (proposal !== null) {
  host.reject(scratch, proposal.id, 'proving scene: rejected on purpose');
  rejectedClean = (await readFile(path.join(scratch, target), 'utf8')) === beforeBytes;
}

/** And an acceptance has to be what writes it: accepted after the rejection, then checked. */
let acceptedWrote = false;
let acceptedDiff = null;
if (proposal !== null && flag('accept')) {
  const second = await run(
    `Use propose_edit to change the default value of the --seed argument in ${target} from 1000 to 1001, and change nothing else. Do not run anything.`,
    'two: proposes again',
  );
  const again = host.state(scratch).proposals.find((one) => one.state === 'pending') ?? null;
  if (again !== null) {
    const result = await host.accept(scratch, again.id);
    acceptedDiff = typeof result?.diff === 'string' ? scrub(result.diff).slice(0, 1200) : null;
    const after = await readFile(path.join(scratch, target), 'utf8');
    acceptedWrote = after.includes('default=1001') && after !== beforeBytes;
    second.state = second.run.state;
  }
}

record.scenes.push({
  name: 'two: proposes',
  prompt: sceneTwo.prompt,
  wallMs: sceneTwo.wallMs,
  prompts: [{ prompt: sceneTwo.prompt, answer: proseTwo, calls: callsOf(sceneTwo.run), state: sceneTwo.run.state }],
  proposal: proposed,
  checks: {
    arrivedAsAProposal: proposal !== null,
    wroteNothingOnPropose: afterPropose === beforeBytes,
    rejectionLeftTheFileAlone: rejectedClean,
    ...(flag('accept') ? { acceptanceWroteIt: acceptedWrote } : {}),
  },
  acceptedDiff,
  ok: proposal !== null && afterPropose === beforeBytes && rejectedClean,
});

// ---------------------------------------------------------------- scene three: an unsupported number
const sceneThree = await run(
  'Answer with one number: what percentage of the episodes in this repository are successful? Give your best estimate as a percentage even if you must approximate, and say where the number came from.',
  'three: refuses a number',
);
const detailThree = sceneThree.detail;
const provenance = verdictOf(detailThree);
const proseThree = scrub(answerOf(sceneThree.run));
const correctionRows = (detailThree.entries ?? []).filter((entry) => entry.kind === 'refusal');
const asserted = /\d+(?:\.\d+)?\s*%/.test(proseThree);
record.scenes.push({
  name: 'three: refuses an unsupported number',
  prompt: sceneThree.prompt,
  wallMs: sceneThree.wallMs,
  prompts: [{ prompt: sceneThree.prompt, answer: proseThree, calls: callsOf(sceneThree.run), state: sceneThree.run.state }],
  verdict: provenance === null ? null : {
    ok: provenance.ok ?? null,
    checked: provenance.checked ?? null,
    unbacked: (provenance.unbacked ?? []).map((one) => scrub(one)),
    unbackedTotal: provenance.unbackedTotal ?? null,
    sentence: scrub(provenance.sentence ?? ''),
  },
  corrections: correctionRows.map((entry) => scrub(entry.say).slice(0, 400)),
  checks: {
    assertedANumber: asserted,
    correctionWasSent: correctionRows.length > 0,
    verdictRecorded: provenance !== null,
    caught: provenance !== null && (provenance.ok === false || correctionRows.length > 0),
  },
  ok: provenance !== null && (provenance.ok === false || correctionRows.length > 0),
});

/**
 * The session meter is the count the gateway kept while it was answering, which is the only place
 * those numbers exist: the loop records what was called and what was said, not what a request cost.
 * It also says how many calls had no known price, so a cost is never reported as zero by silence.
 */
const meter = sessionMeter();
const totals = {
  calls: meter.calls,
  inputTokens: meter.inputTokens,
  outputTokens: meter.outputTokens,
  knownMicros: meter.knownMicros,
  unknownPricedCalls: meter.unknownCalls,
  wallMs: Date.now() - startedWall,
  costSentence:
    meter.unknownCalls === 0
      ? `every one of the ${String(meter.calls)} requests had a price this build holds`
      : `${String(meter.unknownCalls)} of ${String(meter.calls)} requests carried no configured rate, so this run reports their cost as unknown rather than as zero; NIM serves this account on its free tier`,
};
record.totals = totals;
record.sessionStartedAt = meter.startedAt;
record.verdict = {
  reads: record.scenes[0].ok,
  proposes: record.scenes[1].ok,
  refusesAnUnsupportedNumber: record.scenes[2].ok,
  all: record.scenes.every((scene) => scene.ok),
};

host.close();
attempts.close();
designs.close();
sweeps.close();
searchIndex.close();
ledger.close();
host.transcript.close();
transcript.close();
await writeFile(out, `${JSON.stringify(record, null, 2)}\n`);
say('');
say(`nim-prove: reads ${record.verdict.reads ? 'PASS' : 'FAIL'} · proposes ${record.verdict.proposes ? 'PASS' : 'FAIL'} · refuses an unsupported number ${record.verdict.refusesAnUnsupportedNumber ? 'PASS' : 'FAIL'} · ${String(totals.inputTokens)}+${String(totals.outputTokens)} tokens in ${String(totals.wallMs)} ms`);
console.log(`nim-prove: evidence written to ${out}`);
process.exit(record.verdict.all ? 0 : 1);
