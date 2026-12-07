import { failureLine } from '../../../../shared/failures';
import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { mediaUrl } from '../../../../shared/media.ts';
import { refusalSentence } from '../../../../shared/refusal.ts';
import { BENCHMARKS, benchmarkById, isLocalCheckpoint, isServedModel, modelLabel, ranWhere, type BenchmarkId, type Compatibility, type HubModelCard, type ModelTestRequest } from '../../../../shared/model-test.ts';
import { BENCHMARK_RECIPES, BENCHMARK_SUPPORT, supportSentence, type BenchmarkRunner } from '../../../../shared/benchmark-support.ts';
import type { ModelTestCheck, ModelTestRecord } from '../../../../main/model-test/kaggle-eval.ts';
import type { ModelTestScoreView } from '../../../../main/ipc/model-test.ts';
import type { Comparison, EpisodeRow } from '../../../../main/model-test/score.ts';
import { saveCard, signedPoints, type CardInput } from './result-card';
import type { SweepView } from '../../../../main/model-test/sweep.ts';
import { WatchChart } from '../train/WatchRun';
import type { SignedModelTest } from '../../../../main/model-test/sign.ts';
import { StandInBadge } from '../../components/StandInBadge';
import './modeltest.css';

/**
 * Test a robot model (K31 Task 1.8): the sheet that starts a test and the result it lands as.
 *
 * Antigravity's manner, as the rest of Evaluate: a pill in the header row opens a floating panel
 * (as Visualise's Filter does); rows without boxes; one line on screen with the full sentence on
 * hover; the verdict as the one featured card. Every number is the main process's: this file shows
 * scores, it never computes one.
 */

const percent = (value: number): string => `${Math.round(value * 100)}%`;

/** The interval half-width a number of episodes buys at a 50% rate, in points: a planning figure. */
function halfWidth(episodes: number): string {
  return `±${Math.round(196 * Math.sqrt(0.25 / episodes))} pts`;
}

function episodeChoices(benchmark: BenchmarkId): readonly number[] {
  return benchmarkById(benchmark)?.tasks === 1 ? [10, 50, 100] : [1, 5, 10];
}

function downloads(count: number): string {
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1).replace(/\.0$/, '')}M downloads`;
  if (count >= 1000) return `${Math.round(count / 1000)}k downloads`;
  return `${count} downloads`;
}

// The sheet ---------------------------------------------------------------------------------------

export function ModelTestSheet(props: {
  readonly project: string | null;
  readonly compareWith?: string | null;
  readonly onStarted: (run: ModelTestRecord) => void;
}): JSX.Element {
  const bridge = typeof window === 'undefined' ? undefined : window.kepler;
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<readonly HubModelCard[]>([]);
  const [searchNote, setSearchNote] = useState<string | null>(null);
  const [model, setModel] = useState<string | null>(null);
  const [checks, setChecks] = useState<Partial<Record<BenchmarkId, ModelTestCheck | string>>>({});
  const [benchmark, setBenchmark] = useState<BenchmarkId | null>(null);
  const [episodes, setEpisodes] = useState(5);
  const [runner, setRunner] = useState<'kaggle' | 'local' | 'ssh'>('kaggle');
  /** K31: a lab's own simulator from EnvHub, and the person's consent to run its code. */
  const [simPath, setSimPath] = useState('');
  /** K31: a model the team serves (openpi WebSocket or GR00T ZeroMQ), and how it is shown observations. */
  const [serverProtocol, setServerProtocol] = useState<'openpi' | 'gr00t'>('openpi');
  const [serverAddress, setServerAddress] = useState('');
  const [mapping, setMapping] = useState('');
  const [replanEvery, setReplanEvery] = useState(4);
  const [simTrusted, setSimTrusted] = useState(false);
  const [customs, setCustoms] = useState<readonly BenchmarkId[]>([]);
  /** K31: the SSH host a person ran on last, kept on this machine only. */
  const [host, setHost] = useState(() => (typeof localStorage === 'undefined' ? '' : (localStorage.getItem('kepler:ssh-host') ?? '')));
  /** K31: optional Slurm resources, `partition [gpus] [time] [account]`, kept on this machine only. */
  const [slurmText, setSlurmText] = useState(() => (typeof localStorage === 'undefined' ? '' : (localStorage.getItem('kepler:slurm') ?? '')));
  const slurm = parseSlurmText(slurmText);
  const [starting, setStarting] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const input = useRef<HTMLInputElement | null>(null);

  useEffect(() => input.current?.focus(), []);

  /** The Hub's LeRobot models, most downloaded first; an empty box lists the top ones. */
  useEffect(() => {
    if (typeof bridge?.modelTestSearch !== 'function') return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void bridge
        .modelTestSearch({ query, limit: 8 })
        .then((answer) => {
          if (cancelled) return;
          setResults(answer.results);
          setSearchNote(answer.refusal);
        })
        .catch((error: unknown) => !cancelled && setSearchNote(refusalSentence(error)));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [bridge, query]);

  /** Every benchmark judged at once for the picked model, so the incompatible ones say why. */
  const pick = useCallback(
    async (id: string): Promise<void> => {
      setModel(id);
      // A checkpoint on this disk is tested here; an SSH runner would upload it, which is a different test.
      if (isLocalCheckpoint(id)) setRunner('local');
      setChecks({});
      /** A served model runs on a gymnasium simulator only; the LeRobot benchmarks are not asked. */
      if (isServedModel(id)) {
        setBenchmark(null);
        return;
      }
      setBenchmark(null);
      setNote(null);
      if (typeof bridge?.modelTestCheck !== 'function') return;
      const answers = await Promise.all(
        BENCHMARKS.map(async (entry) => {
          /** A checkpoint on this Mac is checked as a local run: Kaggle could never see it. */
          const request: ModelTestRequest = { modelId: id, revision: null, benchmark: entry.id, episodes: entry.tasks === 1 ? 50 : 5, seed: 1000, runner: isLocalCheckpoint(id) ? 'local' : 'kaggle' };
          try {
            return [entry.id, await bridge.modelTestCheck({ request, compareWith: props.compareWith ?? null })] as const;
          } catch (error) {
            return [entry.id, refusalSentence(error)] as const;
          }
        }),
      );
      const found: Partial<Record<BenchmarkId, ModelTestCheck | string>> = Object.fromEntries(answers);
      setChecks(found);
      const first = BENCHMARKS.find((entry) => {
        const check = found[entry.id];
        return typeof check === 'object' && check.compat.every((answer) => answer.ok);
      });
      if (first !== undefined) {
        setBenchmark(first.id);
        setEpisodes(first.tasks === 1 ? 50 : 5);
      }
    },
    [bridge, props.compareWith],
  );

  const picked = benchmark === null ? null : checks[benchmark];
  const check = typeof picked === 'object' ? picked : null;
  const localRefusal = check !== null && !check.local.ok ? check.local : null;

  const start = async (): Promise<void> => {
    if (model === null || benchmark === null || typeof bridge?.modelTestStart !== 'function') return;
    setStarting(true);
    setNote(null);
    try {
      const run = await bridge.modelTestStart({
        request: {
          modelId: model,
          revision: null,
          benchmark,
          episodes,
          seed: 1000,
          runner,
          ...(runner === 'ssh' ? { host: host.trim() } : {}),
          ...(runner === 'ssh' && slurm !== null ? { slurm } : {}),
          ...(benchmark.startsWith('envhub:') ? { trustRemoteCode: true } : {}),
          ...(isServedModel(model) ? { policyConfig: policyConfig() } : {}),
        },
        compareWith: props.compareWith ?? null,
        project: props.project,
      });
      props.onStarted(run);
    } catch (error) {
      setNote(refusalSentence(error));
    } finally {
      setStarting(false);
    }
  };

  /** `model input = simulator key`, one per line, as the policy config the job reads. */
  const policyConfig = (): { obsMap: Record<string, string>; replanEvery: number } => ({
    obsMap: Object.fromEntries(
      mapping
        .split('\n')
        .map((line) => line.split('=').map((part) => part.trim()))
        .filter((parts): parts is [string, string] => parts.length === 2 && parts[0] !== '' && parts[1] !== ''),
    ),
    replanEvery,
  });
  const served = model !== null && isServedModel(model);

  return (
    <div className="model-test-sheet" data-model-test-sheet>
      <input
        ref={input}
        className="model-test-search"
        type="search"
        placeholder={props.compareWith ? `Compare ${props.compareWith} with…` : 'Search Hugging Face models'}
        aria-label="Search Hugging Face models"
        value={query}
        onChange={(event) => {
          setQuery(event.currentTarget.value);
          setModel(null);
        }}
      />
      {/* K31: a checkpoint from your own training run, not only a Hub model. */}
      {typeof bridge?.openFolder !== 'function' ? null : (
        <button
          type="button"
          className="model-test-local"
          data-model-test-local
          title="A LeRobot checkpoint folder from your own training run (checkpoints/<step>/pretrained_model). It runs on your machine over SSH or on this one; Kaggle cannot see files here."
          onClick={() => {
            void bridge.openFolder().then((folder) => {
              if (folder !== null) {
                setQuery('');
                void pick(folder);
              }
            }).catch((error: unknown) => setNote(refusalSentence(error)));
          }}
        >
          Checkpoint on this Mac…
        </button>
      )}
      {/* K31: a model your team already serves: openpi's WebSocket (pi0, pi05…) or GR00T's ZeroMQ. */}
      <form
        className="model-test-sim"
        data-model-test-server
        onSubmit={(event) => {
          event.preventDefault();
          const address = serverAddress.trim();
          const url = /^(wss?|tcp):\/\//.test(address) ? address : `${serverProtocol === 'openpi' ? 'ws' : 'tcp'}://${address}`;
          const id = `served:${serverProtocol}:${url}`;
          if (!isServedModel(id)) {
            setNote('Give the server as host:port, such as gpu-box:8000.');
            return;
          }
          setQuery('');
          void pick(id);
        }}
      >
        <div className="model-test-switch" role="group" aria-label="Server protocol">
          <button type="button" aria-pressed={serverProtocol === 'openpi'} data-model-test-protocol="openpi" onClick={() => setServerProtocol('openpi')} title="openpi's WebSocket server: pi0, pi05 and models wrapped with policy-websocket">
            openpi
          </button>
          <button type="button" aria-pressed={serverProtocol === 'gr00t'} data-model-test-protocol="gr00t" onClick={() => setServerProtocol('gr00t')} title="NVIDIA Isaac GR00T's ZeroMQ policy server. New in this beta: tested against a stand-in server, not yet a real GR00T; please report what happens.">
            GR00T
          </button>
        </div>
        {/* Before the choice, not after it: a person sees what the GR00T path has been tested against. */}
        <span data-standin-surface="gr00t">
          <StandInBadge detail="The GR00T protocol was exercised against a stand-in ZeroMQ server, not a real GR00T policy." />
        </span>
        <input className="model-test-host" aria-label="Model server address" title="Your model server: host:port" placeholder="host:port" spellCheck={false} autoComplete="off" value={serverAddress} onChange={(event) => setServerAddress(event.target.value)} />
        <button type="submit" className="model-test-pill" disabled={serverAddress.trim() === ''}>
          Use
        </button>
      </form>
      {served ? (
        <>
          <p className="model-test-model model-test-model-local" aria-pressed="true" data-model-test-model={model} title={model ?? ''}>
            <span className="model-test-model-id">{modelLabel(model!)}</span>
            <span className="model-test-model-line">served by your team · runs on a gymnasium simulator</span>
          </p>
          <textarea
            className="model-test-mapping"
            aria-label="Observation mapping"
            rows={3}
            spellCheck={false}
            placeholder={'model input = simulator key, one per line\nobservation/state = agent_pos\nobservation/image = pixels/top'}
            value={mapping}
            onChange={(event) => setMapping(event.target.value)}
          />
          <label className="model-test-trust" title="Actions from one answer are played in order before the model is asked again">
            Re-plan every
            <input className="model-test-host model-test-replan" type="number" min={1} max={100} value={replanEvery} onChange={(event) => setReplanEvery(Math.max(1, Math.min(100, Number(event.target.value) || 1)))} />
            steps
          </label>
        </>
      ) : null}
      {model !== null && isLocalCheckpoint(model) ? (
        <p className="model-test-model model-test-model-local" aria-pressed="true" data-model-test-model={model} title={model}>
          <span className="model-test-model-id">{modelLabel(model)}</span>
          <span className="model-test-model-line">checkpoint on this Mac · pinned by its bytes</span>
        </p>
      ) : null}
      {searchNote === null ? null : <p className="model-test-note" title={searchNote}>{searchNote}</p>}
      <ul className="model-test-models" aria-label="Models">
        {(model === null ? results : results.filter((card) => card.id === model)).map((card) => (
          <li key={card.id}>
            <button type="button" className="model-test-model" aria-pressed={model === card.id} data-model-test-model={card.id} onClick={() => void pick(card.id)}>
              <span className="model-test-model-id">{card.id}</span>
              <span className="model-test-model-line">{`${card.licence ?? 'no licence'} · ${downloads(card.downloads)}${card.gated ? ' · gated' : ''}`}</span>
            </button>
          </li>
        ))}
      </ul>

      {model === null ? null : (
        <>
          <p className="model-test-label">Benchmark</p>
          <ul className="model-test-benchmarks" aria-label="Benchmarks">
            {[...(served ? [] : BENCHMARKS), ...customs.map((id) => benchmarkById(id)).filter((entry): entry is NonNullable<typeof entry> => entry !== null)].map((entry) => {
              const answer = checks[entry.id];
              const compat: readonly Compatibility[] = typeof answer === 'object' ? answer.compat : [];
              const refusal = typeof answer === 'string' ? { line: "Couldn't check", sentence: answer } : compat.find((one) => !one.ok);
              const pending = answer === undefined;
              const ok = !pending && refusal === undefined;
              const sentence = refusal?.sentence ?? compat[0]?.sentence ?? '';
              return (
                <li key={entry.id}>
                  <button
                    type="button"
                    className="model-test-benchmark"
                    data-model-test-benchmark={entry.id}
                    data-model-test-ok={ok}
                    aria-pressed={benchmark === entry.id}
                    disabled={!ok}
                    title={pending ? 'Checking' : sentence}
                    onClick={() => {
                      setBenchmark(entry.id);
                      setEpisodes(entry.tasks === 1 ? 50 : 5);
                    }}
                  >
                    <span>{entry.title}</span>
                    <span className="model-test-benchmark-line">{pending ? 'Checking' : (refusal?.line ?? compat[0]?.line ?? '')}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {benchmark === null || benchmark.startsWith('envhub:') || benchmark.startsWith('gym:') ? null : (
            <p className="model-test-support" data-benchmark-support={benchmark} data-benchmark-support-runner={runner === 'ssh' ? 'linux-rtx' : runner === 'local' ? 'mac-local' : 'kaggle-t4'}>
              {supportSentence(benchmark, runner === 'ssh' ? 'linux-rtx' : runner === 'local' ? 'mac-local' : 'kaggle-t4')}
            </p>
          )}
          <details className="model-test-matrix" data-model-test-matrix>
            <summary>Where each benchmark can run</summary>
            <table>
              <thead>
                <tr>
                  <th scope="col">Benchmark</th>
                  {(['mac-local', 'kaggle-t4', 'linux-rtx'] as const).map((runner) => (
                    <th scope="col" key={runner}>
                      {runner === 'mac-local' ? 'This Mac' : runner === 'kaggle-t4' ? 'Kaggle T4' : 'Linux RTX'}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {BENCHMARK_SUPPORT.map((entry) => (
                  <tr key={entry.id} data-support-benchmark={entry.id}>
                    <th scope="row">{entry.title}</th>
                    {(['mac-local', 'kaggle-t4', 'linux-rtx'] as const).map((runner: BenchmarkRunner) => {
                      const support = entry.runners.find((one) => one.runner === runner);
                      return (
                        <td key={runner} data-support-state={support?.status ?? 'refused'} title={support?.why ?? 'Kepler refuses this runner by name.'}>
                          {support?.status ?? 'refused'}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="model-test-recipes-label">Recipe-only paths, copied for a machine you prepare:</p>
            {BENCHMARK_RECIPES.map((recipe) => (
              <div className="model-test-recipe" key={recipe.id} data-recipe={recipe.id}>
                <code>{recipe.command}</code>
                <button type="button" onClick={() => void navigator.clipboard.writeText(recipe.command)}>
                  Copy
                </button>
              </div>
            ))}
          </details>
          {/* K31: your own simulator, packaged for LeRobot's EnvHub and pinned to a commit. */}
          <form
            className="model-test-sim"
            data-model-test-sim
            onSubmit={(event) => {
              event.preventDefault();
              const typed = simPath.trim();
              const id = (served ? (typed.startsWith('gym:') ? typed : `gym:${typed}`) : `envhub:${typed}`) as BenchmarkId;
              const entry = benchmarkById(id);
              if (entry === null) {
                setNote(served ? 'Give the simulator as package/EnvId-vN, such as gymnasium-robotics/FetchReach-v4.' : 'Give the simulator as owner/repo@<40-character commit>: a moving branch is never a benchmark.');
                return;
              }
              if (typeof bridge?.modelTestCheck !== 'function' || model === null) return;
              setNote(null);
              const request: ModelTestRequest = {
                modelId: model,
                revision: null,
                benchmark: id,
                episodes: 50,
                seed: 1000,
                runner: isLocalCheckpoint(model) || served ? 'local' : 'kaggle',
                ...(served ? { policyConfig: policyConfig() } : { trustRemoteCode: true }),
              };
              void bridge
                .modelTestCheck({ request, compareWith: props.compareWith ?? null })
                .then((answer) => {
                  setChecks((current) => ({ ...current, [id]: answer }));
                  setCustoms((current) => (current.includes(id) ? current : [...current, id]));
                  setBenchmark(id);
                  setEpisodes(50);
                })
                .catch((error: unknown) => setNote(refusalSentence(error)));
            }}
          >
            <input
              className="model-test-host"
              aria-label="Your simulator on EnvHub"
              placeholder={served ? 'Your simulator: package/EnvId-vN' : 'Your simulator: owner/repo@commit'}
              spellCheck={false}
              autoComplete="off"
              value={simPath}
              onChange={(event) => setSimPath(event.target.value)}
            />
            {served ? null : (
              <label className="model-test-trust" title="EnvHub runs the repository's own Python code on the machine that tests (LeRobot's trust_remote_code). Only for repositories you trust, pinned to a commit.">
                <input type="checkbox" checked={simTrusted} onChange={(event) => setSimTrusted(event.target.checked)} />
                Run its code
              </label>
            )}
            <button type="submit" className="model-test-pill" disabled={(!served && !simTrusted) || simPath.trim() === ''}>
              Add
            </button>
          </form>
        </>
      )}

      {benchmark === null || check === null ? null : (
        <>
          <div className="model-test-switches">
            <div className="model-test-switch" role="group" aria-label="Episodes">
              {episodeChoices(benchmark).map((count) => {
                const total = count * (benchmarkById(benchmark)?.tasks ?? 1);
                return (
                  <button key={count} type="button" aria-pressed={episodes === count} title={`${total} episodes in all; the interval at 50% would be about ${halfWidth(total)}`} onClick={() => setEpisodes(count)}>
                    {total === count ? `${count}` : `${count} per task`}
                  </button>
                );
              })}
            </div>
            <div className="model-test-switch" role="group" aria-label="Runner">
              <button type="button" aria-pressed={runner === 'kaggle'} title="A private job on a free Kaggle T4" onClick={() => setRunner('kaggle')}>
                Kaggle
              </button>
              <button
                type="button"
                aria-pressed={runner === 'local'}
                disabled={localRefusal !== null}
                title={localRefusal?.sentence ?? 'Run on this machine with LeRobot 0.7.0'}
                onClick={() => setRunner('local')}
              >
                This Mac
              </button>
              <button
                type="button"
                aria-pressed={runner === 'ssh'}
                data-model-test-runner="ssh"
                title="A machine of your own over SSH (a campus GPU box, a lab workstation): keys from ~/.ssh, no Kaggle time. New in this beta: tested against a stand-in, not yet on a real lab machine; please report what happens."
                onClick={() => setRunner('ssh')}
              >
                Your machine
              </button>
            </div>
          </div>
          {runner === 'ssh' ? (
            <div className="model-test-ssh-fields" data-model-test-ssh-fields>
              <input
                className="model-test-host"
                aria-label="SSH host"
                placeholder="host from ~/.ssh/config"
                spellCheck={false}
                autoComplete="off"
                value={host}
                onChange={(event) => {
                  setHost(event.target.value);
                  try { localStorage.setItem('kepler:ssh-host', event.target.value.trim()); } catch { /* private mode */ }
                }}
              />
              <input
                className="model-test-host"
                aria-label="Slurm resources"
                data-model-test-slurm
                placeholder="Slurm, optional: partition GPUs time"
                title="On a cluster, the job goes through Slurm: partition, then GPUs (default 1), time limit (default 2:00:00) and account, such as: gpu 1 4:00:00. Leave empty to run directly on the machine."
                spellCheck={false}
                autoComplete="off"
                value={slurmText}
                onChange={(event) => {
                  setSlurmText(event.target.value);
                  try { localStorage.setItem('kepler:slurm', event.target.value.trim()); } catch { /* private mode */ }
                }}
              />
            </div>
          ) : null}
          <div className="model-test-run">
            {runner === 'ssh' ? (
              <span className="model-test-ssh-note" data-standin-surface="ssh-slurm">
                <StandInBadge detail="SSH and Slurm runs were exercised against a stand-in machine; no real lab GPU box or cluster has run one yet." />
              </span>
            ) : null}
            <span className="model-test-budget" title={check.budgetLine}>
              {runner === 'kaggle' ? check.budgetLine : runner === 'ssh' ? `On ${host.trim() || 'your machine'}${slurm === null ? '' : ` · Slurm ${slurm.partition}, ${String(slurm.gpus)} GPU${slurm.gpus === 1 ? '' : 's'}, ${slurm.time}`} · no Kaggle time` : 'On this machine · no Kaggle time'}
            </span>
            <button type="button" className="model-test-go" data-model-test-run disabled={starting || (runner === 'ssh' && host.trim() === '')} onClick={() => void start()}>
              {starting ? 'Starting' : 'Run'}
            </button>
          </div>
        </>
      )}
      {note === null ? null : (
        <p className="model-test-note" data-model-test-refused title={note}>
          {note}
        </p>
      )}
    </div>
  );
}

// The runs and the result -------------------------------------------------------------------------

/** The tests this machine has run or is running, newest first, kept fresh while any is open. */
export function useModelTests(): { runs: readonly ModelTestRecord[]; examples: readonly ModelTestRecord[]; refresh: () => void } {
  const bridge = typeof window === 'undefined' ? undefined : window.kepler;
  const [runs, setRuns] = useState<readonly ModelTestRecord[]>([]);
  /** K31 (DX-D3): Kepler's shipped real results, shown while a person has none of their own. */
  const [examples, setExamples] = useState<readonly ModelTestRecord[]>([]);
  useEffect(() => {
    if (typeof bridge?.modelTestExamples !== 'function') return;
    void bridge.modelTestExamples().then(setExamples).catch(() => undefined);
  }, [bridge]);
  const refresh = useCallback(() => {
    if (typeof bridge?.modelTestList !== 'function') return;
    /** At launch the page can ask before main has registered the channel; try again soon rather than in 5 s. */
    const attempt = (left: number): void => {
      void bridge.modelTestList().then(setRuns).catch(() => {
        if (left > 0) setTimeout(() => attempt(left - 1), 400);
      });
    };
    attempt(5);
  }, [bridge]);
  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 5000);
    return () => clearInterval(timer);
  }, [refresh]);
  return { runs, examples, refresh };
}

/** Whether a record is one of Kepler's shipped examples rather than the person's own test. */
export const isExampleRun = (run: ModelTestRecord): boolean => run.id.startsWith('example-');

export function ModelTestRuns(props: {
  readonly runs: readonly ModelTestRecord[];
  readonly selected: string | null;
  readonly onSelect: (id: string) => void;
}): JSX.Element | null {
  const bridge = typeof window === 'undefined' ? undefined : window.kepler;
  /** K31: whether simulation ranks these checkpoints as the robot does, once two have both. */
  const [agreement, setAgreement] = useState<{ line: string; sentence: string } | null>(null);
  const finished = props.runs.filter((run) => run.state === 'done').length;
  useEffect(() => {
    if (typeof bridge?.modelTestAgreement !== 'function') return undefined;
    let cancelled = false;
    void bridge
      .modelTestAgreement()
      .then((answer) => !cancelled && setAgreement(answer))
      .catch(() => !cancelled && setAgreement(null));
    return () => {
      cancelled = true;
    };
  }, [bridge, finished]);
  if (props.runs.length === 0) return null;
  return (
    <section className="model-test-runs" aria-label="Model tests">
      <p className="model-test-label">{props.runs.every(isExampleRun) ? 'Example · a real run on a Kaggle T4' : 'Model tests'}</p>
      {agreement === null ? null : (
        <p className="model-test-faults" data-model-test-agreement title={agreement.sentence}>
          {agreement.line}
        </p>
      )}
      <ul>
        {props.runs.slice(0, 6).map((run) => (
          <li key={run.id}>
            <button type="button" className="model-test-row" aria-pressed={props.selected === run.id} data-model-test-run-row={run.state} onClick={() => props.onSelect(run.id)} title={run.sentence}>
              <span className="model-test-dot" data-state={run.state} aria-hidden="true" />
              <span className="model-test-row-model">{run.compareWith === null ? modelLabel(run.request.modelId) : `${modelLabel(run.request.modelId)} vs ${modelLabel(run.compareWith)}`}</span>
              <span className="model-test-row-line">{`${benchmarkById(run.request.benchmark)?.title ?? run.request.benchmark} · ${run.line}`}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ModelTestResult(props: { readonly run: ModelTestRecord; readonly onCompare: (modelId: string) => void; readonly others?: readonly ModelTestRecord[]; readonly onRetried?: () => void }): JSX.Element {
  const bridge = typeof window === 'undefined' ? undefined : window.kepler;
  const { run } = props;
  /** A failed remote run can be asked again: the job may have finished after Kepler stopped. */
  const [retrying, setRetrying] = useState(false);
  const [retryNote, setRetryNote] = useState<string | null>(null);
  const [view, setView] = useState<ModelTestScoreView | null>(null);
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [signed, setSigned] = useState<SignedModelTest | null>(null);
  const [signing, setSigning] = useState(false);
  const [playing, setPlaying] = useState<string | null>(null);
  /** Launch, moment 2: both models' episodes, so the wall can pair them by start. */
  const [sides, setSides] = useState<{ first: { rows: readonly EpisodeRow[]; folder: string | null }; second: { rows: readonly EpisodeRow[]; folder: string | null } } | null>(null);
  const [sharing, setSharing] = useState<string | null>(null);
  const [reported, setReported] = useState<string | null>(null);
  /** M3: the standalone HTML report, opened in the Finder. */
  const [exported, setExported] = useState<string | null>(null);
  /** Launch, moment 3: a fine-tune that tested each checkpoint, drawn as loss and success per checkpoint. */
  const [sweep, setSweep] = useState<SweepView | null>(null);
  useEffect(() => {
    setSweep(null);
    if (run.state !== 'done' || run.compareWith === null || typeof bridge?.modelTestSweep !== 'function') return undefined;
    let live = true;
    void bridge.modelTestSweep({ id: run.id }).then((answer) => live && setSweep(answer)).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [bridge, run.id, run.state, run.compareWith]);
  /** Launch: the result as an image to post. */
  const [carded, setCarded] = useState<string | null>(null);
  const saveImage = async (): Promise<void> => {
    if (view === null) return;
    const bench = benchmarkById(run.request.benchmark)?.title ?? run.request.benchmark;
    const paired = comparison !== null && comparison.ok ? comparison : null;
    const input: CardInput =
      paired === null
        ? {
            title: modelLabel(run.request.modelId),
            subtitle: `${bench} · ${ranWhere(run)}`,
            arms: [{ modelId: modelLabel(run.request.modelId), rate: view.score.rate, low: view.score.low, high: view.score.high }],
            verdict: `${view.score.successes} of ${view.score.episodes} episodes`,
            detail: view.score.perTask.length > 1 ? `${view.score.perTask.length} tasks, interval clustered by task · frames from this run's own episodes` : "Frames from this run's own episodes",
            setup: setupLabel(run),
          }
        : {
            title: `${modelLabel(paired.first.modelId)} vs ${modelLabel(paired.second.modelId)}`,
            subtitle: `${bench} · the same ${paired.pairs} starts for both`,
            arms: [paired.first, paired.second].map((arm) => ({ modelId: modelLabel(arm.modelId), rate: arm.rate, low: arm.low, high: arm.high })),
            verdict: paired.line.split(' · ')[0] ?? paired.line,
            detail: `${signedPoints(paired.deltaPoints)} points · paired 95% interval ${signedPoints(paired.lowPoints)} to ${signedPoints(paired.highPoints)} · p ${paired.p < 0.001 ? '< 0.001' : paired.p.toFixed(2)}`,
            setup: setupLabel(run),
          };
    const frames = view.score.perEpisode.filter((row) => row.video !== null && run.folder !== null).map((row) => ({ url: mediaUrl(`${run.folder}/${row.video}`), passed: row.success }));
    setCarded('Saving…');
    try {
      await saveCard(input, frames, `kepler-${run.request.modelId.replace(/[^\w.-]+/g, '-')}-${run.request.benchmark}.png`);
      setCarded('Image saved');
    } catch (error) {
      setCarded(refusalSentence(error));
    }
    window.setTimeout(() => setCarded(null), 3000);
  };
  /** K31: a finished run this one is compared against on the same starts, without running anything. */
  const [against, setAgainst] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  /** Finished single runs on the same benchmark: an import, a real-robot run, a teammate's result. */
  const candidates = (props.others ?? []).filter(
    (other) => other.id !== run.id && other.state === 'done' && other.compareWith === null && other.request.benchmark === run.request.benchmark,
  );
  const againstRun = candidates.find((other) => other.id === against) ?? null;
  /** K31: a real-robot run tightened by a simulation run on the same starts. */
  const isReal = run.request.benchmark.startsWith('real:');
  const simRuns = (props.others ?? []).filter((other) => other.state === 'done' && other.compareWith === null && !other.request.benchmark.startsWith('real:'));
  const [ppi, setPpi] = useState<{ line: string; sentence: string } | null>(null);
  const [simPicking, setSimPicking] = useState(false);
  const tighten = (simId: string): void => {
    setSimPicking(false);
    void bridge
      ?.modelTestPpi?.({ real: run.id, sim: simId })
      .then(setPpi)
      .catch((error: unknown) => setNote(refusalSentence(error)));
  };

  useEffect(() => {
    setView(null);
    setComparison(null);
    setNote(null);
    setSigned(null);
    setSharing(null);
    setReported(null);
    setExported(null);
    setSides(null);
    if (run.state !== 'done' || typeof bridge?.modelTestScore !== 'function') return;
    let cancelled = false;
    const score = bridge.modelTestScore;
    const againstFolder = (props.others ?? []).find((other) => other.id === against)?.folder ?? null;
    if (run.compareWith !== null) {
      void Promise.all([score({ id: run.id, label: 'a' }), score({ id: run.id, label: 'b' })])
        .then(([a, b]) => !cancelled && setSides({ first: { rows: a.score.perEpisode, folder: run.folder }, second: { rows: b.score.perEpisode, folder: run.folder } }))
        .catch(() => undefined);
    } else if (against !== null) {
      void Promise.all([score({ id: against }), score({ id: run.id })])
        .then(([a, b]) => !cancelled && setSides({ first: { rows: a.score.perEpisode, folder: againstFolder }, second: { rows: b.score.perEpisode, folder: run.folder } }))
        .catch(() => undefined);
    }
    void bridge
      .modelTestScore({ id: run.id })
      .then((answer) => !cancelled && setView(answer))
      .catch((error: unknown) => !cancelled && setNote(refusalSentence(error)));
    if (against !== null && run.compareWith === null && typeof bridge.modelTestCompare === 'function') {
      void bridge
        .modelTestCompare({ first: against, second: run.id })
        .then((answer) => !cancelled && setComparison(answer))
        .catch((error: unknown) => !cancelled && setNote(refusalSentence(error)));
    } else if (run.compareWith !== null && typeof bridge.modelTestCompare === 'function') {
      void bridge
        .modelTestCompare({ first: run.id })
        .then((answer) => !cancelled && setComparison(answer))
        .catch((error: unknown) => !cancelled && setNote(refusalSentence(error)));
    }
    return () => {
      cancelled = true;
    };
  }, [bridge, run.id, run.state, run.compareWith, against]);
  /** A new run on screen starts uncompared. */
  useEffect(() => {
    setAgainst(null);
    setPicking(false);
    setPpi(null);
    setSimPicking(false);
  }, [run.id]);

  const share = async (): Promise<void> => {
    if (typeof bridge?.modelTestShare !== 'function') return;
    setSharing('Sharing');
    try {
      const answer = await bridge.modelTestShare({ id: run.id });
      setSharing(answer === null ? null : answer.line);
      if (answer !== null) setNote(answer.sentence);
    } catch (error) {
      setSharing(null);
      setNote(refusalSentence(error));
    }
  };
  /** The result as Markdown on the clipboard, ready for a pull request or a chat thread. */
  const report = async (): Promise<void> => {
    if (typeof bridge?.modelTestReport !== 'function') return;
    try {
      const answer = await bridge.modelTestReport({ id: run.id, ...(against === null ? {} : { against }) });
      await navigator.clipboard.writeText(answer.markdown);
      setReported('Copied');
      setNote(`Copied the report as Markdown; it is saved at ${answer.file}${answer.htmlFile === undefined ? '' : `, with a standalone HTML copy at ${answer.htmlFile}`}.`);
    } catch (error) {
      setNote(refusalSentence(error));
    }
  };
  /** M3: one file a teammate can open without Kepler, beside the Markdown on the clipboard. */
  const exportHtml = async (): Promise<void> => {
    if (typeof bridge?.modelTestExportHtml !== 'function') return;
    try {
      const answer = await bridge.modelTestExportHtml({ id: run.id, ...(against === null ? {} : { against }) });
      setExported('Exported');
      setNote(answer.sentence);
    } catch (error) {
      setNote(refusalSentence(error));
    }
  };
  /** A teammate's result, read from the team folder: it can be scored and compared, not shared again. */
  const fromTeam = (run as { readonly shared?: unknown }).shared !== undefined;

  const sign = async (): Promise<void> => {
    if (typeof bridge?.modelTestSign !== 'function') return;
    setSigning(true);
    try {
      setSigned(await bridge.modelTestSign({ id: run.id }));
    } catch (error) {
      setNote(refusalSentence(error));
    } finally {
      setSigning(false);
    }
  };

  const benchmark = benchmarkById(run.request.benchmark);
  const episodes = useMemo(() => view?.score.perEpisode ?? [], [view]);
  const faulted = new Set((view?.faults.faults ?? []).map((fault) => fault.seed));
  const signTitle = run.verified ? 'Sign this result so anyone can check it offline' : "This setup is unverified, so Kepler won't sign it: its score may come from a setup mismatch rather than the model.";

  return (
    <section className="model-test-result" data-model-test-result={run.state} aria-label="Model test result">
      <header className="model-test-result-head">
        <div className="model-test-result-title">
          <p className="model-test-label" title={run.compareWith === null ? run.request.modelId : `${run.request.modelId} vs ${run.compareWith}`}>{run.compareWith === null ? modelLabel(run.request.modelId) : `${modelLabel(run.request.modelId)} vs ${modelLabel(run.compareWith)}`}</p>
          <p
            className="model-test-result-scope"
            data-model-test-setup={run.verified ? 'verified' : 'unverified'}
            title={
              run.verified
                ? 'Verified setup: Kepler has run this model on this benchmark at this commit and matched its published number, and the videos were checked. See docs/probes-lerobot.md.'
                : run.sentence
            }
          >
            {`${benchmark?.title ?? run.request.benchmark} · ${ranWhere(run)} · ${setupLabel(run)}`}
          </p>
        </div>
        {run.state === 'done' ? (
          <div className="model-test-actions">
            {run.compareWith === null ? (
              <details className="model-test-open" data-model-test-compare-pick open={picking} onToggle={(event) => setPicking(event.currentTarget.open)}>
                <summary title={againstRun === null ? 'Compare with a finished run on the same starts, or run a second model' : `Compared with ${againstRun.request.modelId} on the same starts`}>
                  {againstRun === null ? 'Compare with…' : `vs ${modelLabel(againstRun.request.modelId)}`}
                </summary>
                {picking ? (
                  <ul className="model-test-sheet model-test-runs" aria-label="Compare with">
                    <li>
                      <button
                        type="button"
                        className="model-test-row"
                        onClick={() => {
                          setPicking(false);
                          props.onCompare(run.request.modelId);
                        }}
                        title="Run a second model on the same episodes and compare them pair by pair"
                      >
                        <span className="model-test-row-model">A new model…</span>
                        <span className="model-test-row-line">Runs on the same starts</span>
                      </button>
                    </li>
                    {against === null ? null : (
                      <li>
                        <button type="button" className="model-test-row" onClick={() => { setAgainst(null); setPicking(false); }} title="Show this run on its own">
                          <span className="model-test-row-model">No comparison</span>
                        </button>
                      </li>
                    )}
                    {candidates.map((other) => (
                      <li key={other.id}>
                        <button
                          type="button"
                          className="model-test-row"
                          aria-pressed={other.id === against}
                          data-model-test-against={other.id}
                          title={other.sentence}
                          onClick={() => {
                            setAgainst(other.id);
                            setPicking(false);
                          }}
                        >
                          <span className="model-test-row-model">{modelLabel(other.request.modelId)}</span>
                          <span className="model-test-row-line">{other.line}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </details>
            ) : null}
            {!isReal || simRuns.length === 0 || typeof bridge?.modelTestPpi !== 'function' ? null : (
              <details className="model-test-open" data-model-test-ppi-pick open={simPicking} onToggle={(event) => setSimPicking(event.currentTarget.open)}>
                <summary title="Tighten this real-robot rate with a simulation run on the same starts: still unbiased however wrong the simulator is">With simulation…</summary>
                {simPicking ? (
                  <ul className="model-test-sheet model-test-runs" aria-label="Simulation runs">
                    {simRuns.map((other) => (
                      <li key={other.id}>
                        <button type="button" className="model-test-row" data-model-test-sim={other.id} title={other.sentence} onClick={() => tighten(other.id)}>
                          <span className="model-test-row-model">{modelLabel(other.request.modelId)}</span>
                          <span className="model-test-row-line">{`${benchmarkById(other.request.benchmark)?.title ?? other.request.benchmark} · ${other.line}`}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </details>
            )}
            <button
                type="button"
                className="model-test-pill"
                data-model-test-card
                disabled={view === null}
                title="Save this result as a card to post (2400 × 1350): the model, the success rate with its interval or the paired verdict, whether the setup is verified, and frames from its own episodes"
                onClick={() => void saveImage()}
              >
                {carded ?? 'Save card'}
              </button>
            {typeof bridge?.modelTestExportHtml !== 'function' ? null : (
              <button
                type="button"
                className="model-test-pill"
                data-model-test-export-html
                disabled={run.state !== 'done'}
                title="Export this result as one standalone HTML file beside the run, then show it in the Finder; it opens without Kepler and keeps the verdict, intervals and per-task counts"
                onClick={() => void exportHtml()}
              >
                {exported ?? 'Export HTML'}
              </button>
            )}
            {typeof bridge?.modelTestReport !== 'function' ? null : (
              <button
                type="button"
                className="model-test-pill"
                data-model-test-report
                title="Copy this result as Markdown (verdict, intervals, per task, how to check it) for a pull request, Slack or a design review"
                onClick={() => void report()}
              >
                {reported ?? 'Copy report'}
              </button>
            )}
            {isExampleRun(run) || fromTeam || typeof bridge?.modelTestShare !== 'function' ? null : (
              <button
                type="button"
                className="model-test-pill"
                data-model-test-share
                disabled={sharing !== null}
                title="Copy this result, without its videos, to your team's shared folder (a synced drive or a git repository); teammates see it in Evaluate"
                onClick={() => void share()}
              >
                {sharing ?? 'Share'}
              </button>
            )}
            {isExampleRun(run) || fromTeam ? null : (
              <button type="button" className="model-test-pill" data-model-test-sign disabled={!run.verified || signing} title={signTitle} onClick={() => void sign()}>
                {signed?.line ?? (signing ? 'Signing' : 'Sign')}
              </button>
            )}
          </div>
        ) : null}
      </header>

      {run.state !== 'done' ? (
        <div className="model-test-stage" data-model-test-stage={run.state}>
          <p className="model-test-headline" title={run.sentence}>{run.line}</p>
          <p className="model-test-sentence" title={run.sentence}>{run.sentence}</p>
          {/** Only a run that stopped, on a machine that still has the job, can be asked again. */}
          {(run.state === 'failed' || run.state === 'cancelled') && run.kaggle !== null && run.kaggle.foreignId !== null && run.folder !== null && typeof bridge?.modelTestRetry === 'function' ? (
            <button
              type="button"
              className="model-test-pill"
              data-model-test-retry
              disabled={retrying}
              title="Ask the machine that ran it whether the job finished, and collect only the files that did not arrive the first time"
              onClick={() => {
                setRetrying(true);
                setRetryNote(null);
                void bridge!
                  .modelTestRetry!({ id: run.id })
                  .then(() => props.onRetried?.())
                  .catch((error: unknown) => setRetryNote(refusalSentence(error)))
                  .finally(() => setRetrying(false));
              }}
            >
              {retrying ? 'Asking…' : 'Try again'}
            </button>
          ) : null}
          {retryNote === null ? null : (
            <p className="model-test-faults" data-model-test-retry-note title={retryNote}>{retryNote}</p>
          )}
        </div>
      ) : null}

      {comparison !== null ? (
        comparison.ok ? (
          <div className="model-test-verdict" data-model-test-verdict={comparison.lowPoints > 0 ? 'b' : comparison.highPoints < 0 ? 'a' : 'none'}>
            <span className="model-test-verdict-head" title={comparison.line}>{comparison.line.split(' · ')[0]}</span>
            <span className="model-test-facts">{`${comparison.line.split(' · ').slice(1).map((part) => `${part} · `).join('')}${comparison.deltaPoints >= 0 ? '+' : '−'}${Math.abs(comparison.deltaPoints).toFixed(0)} pts · ${comparison.lowPoints.toFixed(0)} to ${comparison.highPoints.toFixed(0)} · p ${comparison.p < 0.001 ? '< 0.001' : comparison.p.toFixed(3)} · ${comparison.pairs} pairs`}</span>
            <ul className="model-test-arms" aria-label="Both models">
              {[comparison.first, comparison.second].map((arm) => (
                <li key={arm.label} title={arm.sentence}>
                  <span className="model-test-row-model">{arm.modelId}</span>
                  <span>{percent(arm.rate)}</span>
                  <span className="model-test-row-line">{`${percent(arm.low)}–${percent(arm.high)}`}</span>
                </li>
              ))}
            </ul>
            <p className="model-test-sentence" title={comparison.sentence}>{`${comparison.bOnly} episodes only the second solved, ${comparison.aOnly} only the first, ${comparison.ties} the same for both`}</p>
            {/* Launch, moment 2: when the paired rule decided early, the GPU time it saved, up front. */}
            {/decided after/i.test(run.sentence) ? (
              <p className="model-test-decided" data-model-test-decided title={run.sentence}>{run.sentence.replace(/^.*?(decided after [^,.]*).*$/i, (_m, part: string) => `Stopped early: ${part}`)}</p>
            ) : null}
          </div>
        ) : (
          <p className="model-test-headline" title={comparison.sentence}>{comparison.line}</p>
        )
      ) : null}

      {view === null ? null : (
        <>
          {comparison !== null && comparison.ok ? null : (
            <div className="model-test-score" data-model-test-rate={view.score.rate}>
              <span className="model-test-big" data-model-test-big>{percent(view.score.rate)}</span>
              <span className="model-test-interval" title={view.score.sentence}>{`${percent(view.score.low)}–${percent(view.score.high)}`}</span>
              <span className="model-test-n">{`${view.score.successes} of ${view.score.episodes}`}</span>
              {/* The interval as a bar on 0–100 %, the rate a mark inside it: the width is the honesty. */}
              <span className="model-test-ci" aria-hidden="true" data-model-test-ci>
                <span className="model-test-ci-range" style={{ left: `${(view.score.low * 100).toFixed(1)}%`, width: `${Math.max(0.5, (view.score.high - view.score.low) * 100).toFixed(1)}%` }} />
                <span className="model-test-ci-mark" style={{ left: `${(view.score.rate * 100).toFixed(1)}%` }} />
              </span>
              <p className="model-test-sentence" title={view.score.sentence}>
                {view.withoutFaults === null
                  ? view.faults.line
                  : `${percent(view.withoutFaults.successes / view.withoutFaults.episodes)} without ${view.withoutFaults.removed} simulator fault${view.withoutFaults.removed === 1 ? '' : 's'}`}
              </p>
            </div>
          )}
          {ppi === null ? null : (
            <p className="model-test-faults" data-model-test-ppi title={ppi.sentence}>{ppi.line}</p>
          )}
          {view.failures === undefined || view.failures === null || view.failures.length === 0 || (comparison !== null && comparison.ok) ? null : (
            <p className="model-test-faults" data-model-test-failures title="Why trials failed, as the operator recorded them on the robot">{`Failures: ${failureLine(view.failures)}`}</p>
          )}
          {view.withoutFaults === null && !view.faults.checked ? null : (
            <p className="model-test-faults" data-model-test-caveat title={view.faults.sentence}>{view.faults.sentence}</p>
          )}
          {view.score.perTask.length > 1 && !(comparison !== null && comparison.ok) ? (
            <ul className="model-test-tasks" aria-label="Per task">
              {view.score.perTask.map((task) => (
                <li key={task.task} title={`${task.task}: ${task.successes} of ${task.episodes} episodes`}>
                  <span>{taskLabel(task.task, view.score.perTask)}</span>
                  <span className="model-test-row-line">{`${task.successes} of ${task.episodes}`}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {sweep === null ? null : (
            <section className="model-test-sweep" data-model-test-sweep={sweep.rows.length} aria-label="Every checkpoint on the same starts">
              <p className="model-test-wall-head" title={sweep.training?.sentence}>{`Every checkpoint on the same starts · ${sweep.training?.line ?? ''}`}</p>
              <WatchChart view={sweep as never} />
            </section>
          )}
          {comparison !== null && comparison.ok && sides !== null ? (
            <DifferenceWall first={{ ...sides.first, name: comparison.first.modelId }} second={{ ...sides.second, name: comparison.second.modelId }} />
          ) : (
            <EpisodeGrid rows={episodes} folder={run.folder} faulted={faulted} playing={playing} onPlay={setPlaying} />
          )}
          <details className="model-test-details">
            <summary>Details</summary>
            {view.commands.map((command) => (
              <pre key={command} className="mono-code">{command}</pre>
            ))}
            <p className="model-test-sentence">{`Folder ${run.folder ?? ''} · commit ${run.revisions[0]?.slice(0, 12) ?? ''}`}</p>
            {signed?.bundle ? <pre className="mono-code">{`node bin/kepler-verify.mjs ${signed.bundle}`}</pre> : null}
          </details>
        </>
      )}
      {signed === null ? null : <p className="model-test-note" title={signed.sentence}>{signed.sentence}</p>}
      {note === null ? null : <p className="model-test-note" title={note}>{note}</p>}
    </section>
  );
}

/** `gpu`, `gpu 2`, `gpu 2 4:00:00`, `gpu 2 4:00:00 robotics`; the main process checks every field. */
function parseSlurmText(text: string): { partition: string; gpus: number; time: string; account?: string } | null {
  const [partition, gpus, time, account] = text.trim().split(/\s+/);
  if (partition === undefined || partition === '') return null;
  return { partition, gpus: gpus === undefined ? 1 : Number(gpus), time: time ?? '2:00:00', ...(account === undefined ? {} : { account }) };
}

/**
 * A LeRobot suite is one group with numbered tasks ("libero_spatial 3" reads as Task 3); imported
 * and real results name each task by its group ("lift_cube 0" reads as lift_cube).
 */
function taskLabel(name: string, all: readonly { readonly task: string }[]): string {
  const groups = new Set(all.map((one) => one.task.replace(/ \d+$/, '')));
  return groups.size === 1 ? name.replace(/^.*?(\d+)$/, 'Task $1') : name.replace(/ 0$/, '');
}

/**
 * K31: the setup label. 'Verified setup' means Kepler ran the pairing and matched a published number;
 * that check is about simulation runs, so an operator's real-robot trials and imported results say
 * how they were scored instead of 'Unverified setup'.
 */
function setupLabel(run: ModelTestRecord): string {
  const where = ranWhere(run);
  if (where === 'Real robot') return 'Scored by an operator';
  if (where === 'Imported') return 'Scored by Kepler';
  return run.verified ? 'Verified setup' : 'Unverified setup';
}

const EPISODES_SHOWN = 10;

function EpisodeGrid(props: {
  readonly rows: readonly EpisodeRow[];
  readonly folder: string | null;
  readonly faulted: ReadonlySet<number>;
  readonly playing: string | null;
  readonly onPlay: (video: string | null) => void;
}): JSX.Element {
  /** Failures come first, so the first two rows are the ones worth watching; the rest on request. */
  const [all, setAll] = useState(false);
  const shown = all ? props.rows : props.rows.slice(0, EPISODES_SHOWN);
  return (
    <>
    <ul className="model-test-episodes" aria-label="Episodes, failures first">
      {shown.map((row) => {
        const fault = row.seed !== null && props.faulted.has(row.seed);
        const outcome = fault ? 'fault' : row.success ? 'pass' : 'fail';
        const label = `${row.task_id === null ? '' : `Task ${row.task_id} · `}seed ${row.seed ?? row.episode} · ${fault ? 'simulator fault' : row.success ? 'solved' : 'failed'}`;
        const video = row.video !== null && props.folder !== null ? `${props.folder}/${row.video}` : null;
        return (
          <li key={`${row.task_group ?? ''}-${row.task_id ?? ''}-${row.seed ?? row.episode}`} className="model-test-episode" data-outcome={outcome} title={label}>
            {video === null ? (
              <span className="model-test-tile" aria-label={label}>
                <span className="model-test-dot" data-state={outcome} />
              </span>
            ) : (
              <button type="button" className="model-test-tile" aria-label={`Play ${label}`} onClick={() => props.onPlay(props.playing === video ? null : video)}>
                <video src={mediaUrl(video)} muted playsInline preload="metadata" autoPlay={props.playing === video} loop={props.playing === video} />
                <span className="model-test-dot" data-state={outcome} />
              </button>
            )}
            <span className="model-test-caption" aria-hidden="true">
              <span className="model-test-caption-seed">{`${row.task_id === null ? '' : `T${row.task_id} · `}seed ${row.seed ?? row.episode}`}</span>
              <span className="model-test-caption-outcome" data-state={outcome}>{fault ? 'Fault' : row.success ? 'Solved' : 'Failed'}</span>
            </span>
          </li>
        );
      })}
    </ul>
    {props.rows.length > EPISODES_SHOWN ? (
      <button type="button" className="model-test-more" data-model-test-more onClick={() => setAll(!all)} title={all ? 'Show only the first episodes, failures first' : 'Show every episode, failures first'}>
        {all ? 'Fewer episodes' : `All ${String(props.rows.length)} episodes`}
      </button>
    ) : null}
    </>
  );
}

/** Pairs both models' episodes by their start (task and seed), as the paired test does. */
export function pairByStart(first: readonly EpisodeRow[], second: readonly EpisodeRow[]): { readonly firstOnly: readonly [EpisodeRow, EpisodeRow][]; readonly secondOnly: readonly [EpisodeRow, EpisodeRow][] } {
  const key = (row: EpisodeRow): string => `${row.task_group ?? ''}|${row.task_id ?? ''}|${row.seed ?? row.episode}`;
  const other = new Map(second.map((row) => [key(row), row]));
  const firstOnly: [EpisodeRow, EpisodeRow][] = [];
  const secondOnly: [EpisodeRow, EpisodeRow][] = [];
  for (const row of first) {
    const match = other.get(key(row));
    if (match === undefined || match.success === row.success) continue;
    (row.success ? firstOnly : secondOnly).push([row, match]);
  }
  return { firstOnly, secondOnly };
}

/**
 * Launch, moment 2: where two models part. Every start only one of them solved, both videos side by
 * side; one click plays the pair together. The verdict above says whether the split is real.
 */
function DifferenceWall(props: {
  readonly first: { readonly rows: readonly EpisodeRow[]; readonly folder: string | null; readonly name: string };
  readonly second: { readonly rows: readonly EpisodeRow[]; readonly folder: string | null; readonly name: string };
}): JSX.Element {
  const { firstOnly, secondOnly } = useMemo(() => pairByStart(props.first.rows, props.second.rows), [props.first.rows, props.second.rows]);
  const [playing, setPlaying] = useState<string | null>(null);
  const tile = (row: EpisodeRow, folder: string | null, solved: boolean, key: string): JSX.Element => {
    const video = row.video !== null && folder !== null ? `${folder}/${row.video}` : null;
    return (
      <span className="model-test-wall-side" data-outcome={solved ? 'pass' : 'fail'}>
        {/* '#t=0.5' asks for a frame at half a second, so a paused tile shows the scene rather than black. */}
        {video === null ? <span className="model-test-tile" /> : <video src={playing === key ? mediaUrl(video) : `${mediaUrl(video)}#t=0.5`} muted playsInline preload="metadata" autoPlay={playing === key} loop={playing === key} />}
        <span className="model-test-dot" data-state={solved ? 'pass' : 'fail'} />
      </span>
    );
  };
  const [more, setMore] = useState(false);
  const shortName = (name: string): string => name.split('/').pop() ?? name;
  const column = (title: string, pairs: readonly [EpisodeRow, EpisodeRow][], firstSolved: boolean): JSX.Element => (
    <section className="model-test-wall-column" aria-label={title}>
      <p className="model-test-wall-title">
        <span className="model-test-dot" data-state="pass" aria-hidden="true" />
        <span>{title}</span>
        <span className="model-test-wall-count">{String(pairs.length)}</span>
      </p>
      {pairs.length === 0 ? <p className="model-test-wall-none">No start went this way</p> : null}
      <ul className="model-test-wall-pairs">
        {(more ? pairs : pairs.slice(0, 6)).map(([a, b]) => {
          const key = `${a.task_group ?? ''}-${a.task_id ?? ''}-${a.seed ?? a.episode}`;
          const label = `${a.task_id === null ? '' : `Task ${a.task_id} · `}seed ${a.seed ?? a.episode}`;
          return (
            <li key={key}>
              <button type="button" className="model-test-wall-pair" data-wall-pair={key} title={`${label}: ${firstSolved ? props.first.name : props.second.name} solved it, the other did not. Play both.`} onClick={() => setPlaying(playing === key ? null : key)}>
                {tile(a, props.first.folder, a.success, key)}
                {tile(b, props.second.folder, b.success, key)}
              </button>
              <span className="model-test-wall-label">{label}</span>
            </li>
          );
        })}
      </ul>
      {!more && pairs.length > 6 ? (
        <button type="button" className="model-test-more" onClick={() => setMore(true)}>{`${String(pairs.length - 6)} more`}</button>
      ) : null}
    </section>
  );
  return (
    <div className="model-test-wall" data-model-test-wall={`${String(firstOnly.length)}-${String(secondOnly.length)}`}>
      <div className="model-test-wall-header">
        <p className="model-test-wall-head">Where they differ</p>
        <p className="model-test-wall-legend" title="Every pair is the same start (task and seed) run by both models. Click a pair to play both together.">
          {`Same start side by side · left ${shortName(props.first.name)}, right ${shortName(props.second.name)}`}
        </p>
      </div>
      <div className="model-test-wall-columns">
        {column(`Only ${shortName(props.second.name)} solved`, secondOnly, false)}
        {column(`Only ${shortName(props.first.name)} solved`, firstOnly, true)}
      </div>
    </div>
  );
}
