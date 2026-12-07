import { useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { Bot, Check, ChevronDown, ChevronUp, Copy, Database, Plus, MessageCircleQuestion, Search, FolderOpen, Hand, Package, RotateCw, X, Gauge, Radio, ScanSearch, Server, FileInput, LineChart, type LucideIcon } from 'lucide-react';
import { examplesFor } from '../../../../shared/stack-examples.ts';
import { StandInBadge } from '../../components/StandInBadge';
import { homeCards, type HomeCard } from '@renderer/design/stacks';
import { useStacks } from '@renderer/state/stacks';
import { openFolderFlow } from '@renderer/state/open-folder';
import { stationById } from '@renderer/design/shell';
import { SURFACE_STATES, loopStateOf, stateAttributes } from '@renderer/design/states';
import { refusalSentence } from '../../../../shared/refusal.ts';
import { listEmbodiments } from '../../../../shared/embodiment/registry.ts';
import { AGENT_STOP, COMPOSER_FILL, takePendingFill, askAgent, askOrQueue, ensureQueueDrain, investigateAgents, retryActive, stopRun, wasStopped } from '@renderer/state/loop-actions';
import { OperationPane } from '../../components/OperationPane';
import { useLoopRun } from '@renderer/state/loop-run';
import { openRoot, useKeplerStore } from '@renderer/state/store';
import { useSettingValue } from '@renderer/state/appearance';
import { useSelection } from '@renderer/state/selection';
import { ago, claimState, elapsedLabel, honestyOf, pct, rowsOf, stateWord, stepClock, whatOf, UNSIGNED, type RowState } from './loop';
import { SceneSketch } from './SceneSketch';
import { RecentWork } from './RecentWork';
import { KeplerMark } from '../../components/KeplerMark';
import { SkillMenu } from './SkillMenu';
import { episodeMention, expandMentions, insertMention, matchMentions, mentionQuery, type Mention } from './mention';
import { matchSkills, skillPrompt, slashQuery, type SlashSkill } from './skill-slash';
import './loop.css';

const STATION = stationById('loop');

const STATE_WORD: Readonly<Record<RowState, string>> = {
  waiting: 'waiting',
  running: 'running',
  ran: 'done',
  refused: 'refused',
  skipped: 'skipped',
  working: 'working',
};

const PLACEHOLDER = 'pick up the red cup and put it in the drawer';

/**
 * Two sentences under the field, because a first-run person should meet the refusal in the first
 * minute rather than read about it.
 *
 * Neither chip is an illustration. `the wide cup` resolves to a cup 80 mm across, the SO-101's jaws
 * open 50 mm, and the reachability step answers that from geometry in about forty milliseconds
 * having written no file — so `pick up the wide cup` is a real question with a real answer, and it
 * is the first thing the field offers. The second chip is the same loop on a sentence that can run.
 * A chip writes its sentence into the field and presses nothing: whatever comes back is what this
 * machine said about that sentence, and a suggestion that ran itself would be a result nobody asked
 * for on a first launch.
 */
/** The glyph each stack example draws, mapped once so the shared examples stay UI-free. */
const EXAMPLE_GLYPHS: Readonly<Record<string, LucideIcon>> = {
  hand: Hand,
  package: Package,
  search: Search,
  radio: Radio,
  server: Server,
  database: Database,
  gauge: Gauge,
};

/** In Ask mode the examples are questions for the agent, not tasks for the robot. */
const QUESTIONS = [
  { id: 'why', title: 'Explain a failure', sentence: 'why did the last run fail?', Glyph: MessageCircleQuestion },
  { id: 'outliers', title: 'Find outliers', sentence: 'which episodes look unlike the rest?', Glyph: Search },
] as const;

/**
 * The two worlds, and the one line that says what the difference is.
 *
 * The distinction is not a setting a person is expected to know: kinematic carries the cup because
 * the plan puts it in the hand, so an episode cannot fail; physics closes a jaw on it and lets
 * contact decide. Both sentences are the product's own, and the cost beside each is measured on this
 * machine rather than quoted from a specification.
 */
const MODES = [
  {
    id: 'kinematic',
    name: 'kinematic',
    note: 'kinematic carries the cup: the plan puts it in the hand, so no episode can fail',
  },
  {
    id: 'physics',
    name: 'physics',
    note: 'physics grips it: a jaw closes on the cup through contact, so a grasp can fail',
  },
] as const;

/**
 * Milliseconds as the shortest true sentence about them.
 *
 * Seconds up to two minutes, because the trade this line exists to show is 19 s against 82 s and
 * `1.4 min` hides the ratio a person is deciding on.
 */
/**
 * The loop's surface: one sentence in, nine steps watched, a claim out.
 *
 * The order of this surface is the argument the product makes about itself. The sentence goes to
 * the reachability check first and alone, because a cup wider than the jaw is a fact available in
 * the first second and finding it after two hundred demonstrations spends a person's ten minutes on
 * a task the machine already knew was impossible. Only when that comes back possible does the run
 * start, and then every row that lands is the run's own row, forwarded as it is pushed.
 *
 * Nothing here computes a statistic. The rate, the interval, the design effect, the grouped failures
 * and the verifier's line are all copied from the trial, and the only number this surface produces
 * is the clock beside the step in flight — which is why that clock is labelled as elapsed time and
 * never drawn as a bar that would claim to know how far along the work is.
 */
export function LoopStation(): JSX.Element {
  const phase = useLoopRun((state) => state.phase);
  const asked = useLoopRun((state) => state.asked);
  const answer = useLoopRun((state) => state.answer);
  const detail = useLoopRun((state) => state.detail);
  const rows = useLoopRun((state) => state.rows);
  const trial = useLoopRun((state) => state.trial);
  const signature = useLoopRun((state) => state.signature);
  const mode = useLoopRun((state) => state.mode);
  const costs = useLoopRun((state) => state.costs);
  /** Modes already asked for, so one world's answer does not ask for the other twice. */
  const requested = useRef(new Set<string>());
  const runningId = useLoopRun((state) => state.runningId);
  const intent = useLoopRun((state) => state.intent);
  const agentAnswering = useLoopRun((state) => state.asking);
  /** Antigravity greets by name; Kepler does when Settings › Appearance has one, and greets nobody otherwise. */
  const greetName = useSettingValue('appearance.name').trim().split(/\s+/)[0] ?? '';
  const contextRoot = useKeplerStore((state) => openRoot(state));
  /** The model Ask talks to, as Antigravity's composer names it; read when Ask is chosen. */
  const [askModel, setAskModel] = useState<string | null>(null);
  useEffect(() => {
    if (intent !== 'ask') return undefined;
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (bridge?.agentStatus === undefined) {
      setAskModel(null);
      return undefined;
    }
    let live = true;
    void bridge
      .agentStatus()
      .then((next) => {
        if (live) setAskModel(next.provider === null ? null : next.provider.model === '' ? next.provider.kind : next.provider.model);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [intent]);
  const robotName = listEmbodiments()[0]?.id ?? null;
  const threadView = useLoopRun((state) => state.view);
  const queued = useLoopRun((state) => state.queued);
  const activeId = useLoopRun((state) => state.activeId);
  const startedAt = useLoopRun((state) => state.tasks.find((task) => task.id === state.activeId)?.at ?? null);
  const [errorShut, setErrorShut] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const { iterations } = useSelection();
  const setStation = useKeplerStore((state) => state.setStation);
  /** Launch plan: what this person works with (asked on first launch); null keeps Home as it was. */
  const stacks = useStacks((state) => state.stacks);
  // The store is a module singleton, so a window that mounted after another surface wrote the
  // answer still reads the file once on mount rather than trusting the value it was born with.
  useEffect(() => {
    useStacks.getState().refresh();
  }, []);
  const tailored = stacks === null ? null : homeCards(stacks);
  /** B8: chips that are true for the stack the welcome stored, not a fixed LeRobot pair. */
  const examples = examplesFor(stacks);
  /** Open a station, then the sheet or control on it a card names, once the station has drawn. */
  const openOn = (station: 'evaluate' | 'train' | 'data', selector: string | null): void => {
    setStation(station);
    if (selector === null) return;
    window.setTimeout(() => {
      const target = document.querySelector<HTMLElement>(selector);
      if (target instanceof HTMLDetailsElement) target.open = true;
      else target?.click();
    }, 120);
  };
  const setIteration = useKeplerStore((state) => state.setIteration);

  const [sentence, setSentence] = useState('');
  /** Ask as four lanes: one question, the dataset/simulation/measurement/patch jobs at once. */
  const [lanes, setLanes] = useState(false);
  /** The work log is open while the run works and folds once it is done, unless a person chose. */
  const [workOpen, setWorkOpen] = useState<boolean | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const field = useRef<HTMLInputElement | null>(null);
  /** Saved skills for the `/` menu, read from the project's, the person's and the built-in folders. */
  const [skills, setSkills] = useState<readonly SlashSkill[]>([]);
  const [slashAt, setSlashAt] = useState(0);
  useEffect(() => {
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (typeof bridge?.skillsList !== 'function') return undefined;
    let live = true;
    void bridge
      .skillsList(contextRoot == null ? {} : { root: contextRoot })
      .then((list) => {
        if (live) setSkills(list.skills.map((skill) => ({ id: skill.id, title: skill.title, description: skill.description })));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [contextRoot]);
  useEffect(() => {
    const fill = (event: Event): void => {
      const text = (event as CustomEvent<{ text?: string }>).detail?.text;
      if (typeof text !== 'string') return;
      takePendingFill();
      setSentence(text);
      window.setTimeout(() => field.current?.focus(), 0);
    };
    const pending = takePendingFill();
    if (pending !== null) fill(new CustomEvent(COMPOSER_FILL, { detail: { text: pending } }));
    window.addEventListener(COMPOSER_FILL, fill);
    return () => window.removeEventListener(COMPOSER_FILL, fill);
  }, []);
  /** K31 (M4): what `@` can point at: model tests, the open dataset and its episodes, Hub models. */
  const [mentions, setMentions] = useState<readonly Mention[]>([]);
  /** Two primitives rather than one object, so the selector does not make a new value every render. */
  const datasetRoot = useKeplerStore((state) => (state.dataset.status === 'ready' ? state.dataset.index.root : null));
  const datasetEpisodes = useKeplerStore((state) => (state.dataset.status === 'ready' ? state.dataset.index.episodes.length : 0));
  const openDataset = useMemo(() => (datasetRoot === null ? null : { root: datasetRoot, episodes: datasetEpisodes }), [datasetRoot, datasetEpisodes]);
  useEffect(() => {
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    let live = true;
    const base: Mention[] = [];
    if (openDataset !== null) {
      base.push({
        id: 'dataset',
        title: openDataset.root.split('/').pop() ?? openDataset.root,
        description: `The open dataset, ${String(openDataset.episodes)} episodes`,
        context: `the dataset open in Kepler at ${openDataset.root} (${String(openDataset.episodes)} episodes)`,
      });
    }
    setMentions(base);
    if (typeof bridge?.modelTestList !== 'function') return undefined;
    void bridge
      .modelTestList()
      .then((runs) => {
        if (!live) return;
        setMentions([
          ...base,
          ...runs.slice(0, 12).map((run) => ({
            id: `test:${run.id.slice(-6)}`,
            title: run.request.modelId,
            description: `${run.compareWith === null ? run.request.modelId : `${run.request.modelId} vs ${run.compareWith}`} · ${run.line}`,
            context: `the model test ${run.id} (${run.request.modelId} on ${run.request.benchmark}, ${run.state}): ${run.sentence}${run.folder === null ? '' : ` Its folder is ${run.folder}; read it with model_test_status using id ${run.id}.`}`,
          })),
        ]);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [openDataset?.root, openDataset?.episodes]);
  const mentioning = mentionQuery(sentence);
  const mentionItems =
    mentioning === null ? null : [...(episodeMention(mentioning, openDataset) === null ? [] : [episodeMention(mentioning, openDataset)!]), ...matchMentions(mentions, mentioning)];
  const slash = slashQuery(sentence);
  const slashSkills = slash === null || skills.length === 0 ? (mentionItems === null || mentionItems.length === 0 ? null : mentionItems) : matchSkills(skills, slash);
  const isMention = slash === null && mentionItems !== null && mentionItems.length > 0;
  const pickSkill = (skill: SlashSkill): void => {
    if (isMention) {
      setSentence(insertMention(sentence, skill as Mention));
      setSlashAt(0);
      field.current?.focus();
      return;
    }
    setSentence(`/${skill.id} `);
    setSlashAt(0);
    field.current?.focus();
  };
  /** The end of the thread: kept in view while the run streams, as Cursor follows its agent. */
  const threadEnd = useRef<HTMLDivElement | null>(null);

  /**
   * One listener for the life of the application, not of the station.
   *
   * It reads nothing from the render that registered it: each row is folded into the store by an
   * updater, so a row that arrives while a person is looking at another station still lands.
   */
  useEffect(() => {
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (bridge?.onExperimentProgress === undefined) return undefined;
    return bridge.onExperimentProgress((row) => useLoopRun.getState().row(row, performance.now()));
  }, []);

  /** The clock beside the step in flight, and only while something is in flight. */
  useEffect(() => {
    if (phase !== 'running') {
      setElapsed(0);
      return undefined;
    }
    const id = setInterval(() => setElapsed(performance.now() - useLoopRun.getState().lastRowAt), 250);
    return () => clearInterval(id);
  }, [phase]);

  /**
   * An empty loop puts the cursor in its only field; a loop holding a result does not.
   *
   * The station is where the application opens, and a person's first keystroke should be the
   * sentence rather than a hunt for the field. A person who comes back to read a finished run is
   * not typing, so their keys stay the application's.
   */
  const onHome = useKeplerStore((state) => state.station === 'loop');
  useEffect(() => {
    // Home stays mounted behind other pages, so arriving back counts as arriving.
    if (phase === 'idle' && onHome) field.current?.focus();
  }, [phase, onHome]);

  /**
   * Both worlds, costed once, by stepping one episode of each on this machine.
   *
   * Kinematic answers in milliseconds and physics takes about a second, so the pair lands before a
   * person has finished choosing. The physics answer also carries the refusal when the simulator
   * cannot step here, which is what turns `physics` into a button that says why it will not start
   * rather than a run that quietly measured the other world.
   */
  useEffect(() => {
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (bridge?.experimentModeCost === undefined) return;
    const text = PLACEHOLDER;
    for (const option of MODES) {
      if (costs[option.id] !== undefined || requested.current.has(option.id)) continue;
      // The first answer landing re-runs this effect for the other mode. Ask each world once from
      // this surface; the environment builder also shares an in-flight build, because a remount
      // resets this set while the first build is still running.
      requested.current.add(option.id);
      void bridge
        .experimentModeCost({ mode: option.id, sentence: text })
        .then((cost) => useLoopRun.getState().measured(cost))
        .catch(() => requested.current.delete(option.id));
    }
    // Only when a mode has no measurement yet: a cost is a measurement, not state to re-take.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [costs.kinematic, costs.physics]);

  useEffect(() => ensureQueueDrain(), []);

  /**
   * Follow the stream: when a step lands or the result arrives, the thread keeps its end in view,
   * unless the person has scrolled up to read, in which case it leaves them where they are.
   */
  const landed = rows.length + (trial === null ? 0 : 1) + (detail === null ? 0 : 1);
  useEffect(() => {
    const end = threadEnd.current;
    if (end === null || typeof end.scrollIntoView !== 'function') return;
    const below = end.getBoundingClientRect().top - window.innerHeight;
    if (below < 240) end.scrollIntoView({ block: 'end', behavior: 'smooth' });
  }, [landed]);

  /**
   * Ask, or queue behind the run that is working (Cursor's and Antigravity's default): the field
   * never locks while the machine works, and what was typed starts when the run ends.
   */
  const run = (event: { preventDefault(): void }): void => {
    event.preventDefault();
    const skillAsk = skillPrompt(sentence, skills);
    if (skillAsk !== null) {
      if (askAgent(skillAsk)) setSentence('');
      return;
    }
    if (intent === 'ask') {
      const question = expandMentions(sentence, [...mentions, ...(sentence.match(/@episode:\d+/g) ?? []).map((tag) => episodeMention(tag.slice(1), openDataset)).filter((one): one is Mention => one !== null)]);
      if (lanes ? investigateAgents(question) : askAgent(question)) setSentence('');
      return;
    }
    if (askOrQueue(sentence) !== 'empty') setSentence('');
  };

  const sign = async (): Promise<void> => {
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (bridge?.signExperiment === undefined || trial === null) return;
    const result = await bridge.signExperiment(trial.folder).catch((error: unknown) => ({
      verified: false,
      verify: null,
      bundle: null,
      sentence: refusalSentence(error),
    }));
    useLoopRun.getState().signWith({ verify: result.verify, sentence: result.sentence });
  };

  const view = rowsOf({ steps: rows, running: phase === 'running' || phase === 'checking' });
  const result = trial?.result ?? null;
  const audit = result?.audit ?? null;
  const paired = result?.paired ?? null;
  const claim = trial?.claim ?? null;
  const failures = trial?.failures ?? [];
  const failureRow = rows.find((row) => row.step === 'failures')?.sentence ?? null;
  const ranCount = view.filter((row) => row.state === 'ran' || row.state === 'refused').length;
  const what = result === null ? null : whatOf(result, failures);
  const state = loopStateOf(phase, result !== null);

  /** A chip writes its sentence into the field and puts the cursor at the end. Nothing runs. */
  const fill = (text: string): void => {
    setSentence(text);
    field.current?.focus();
    field.current?.setSelectionRange(text.length, text.length);
  };

  const asking = threadView === 'ask';
  const idle = !asking && result === null && rows.length === 0 && (phase === 'idle' || phase === undefined);
  const busy = phase === 'running' || phase === 'checking';
  /** A run is in flight somewhere, so what is typed now waits for it. */
  const queueing = runningId !== null;
  const failure = phase === 'failed' && detail !== null && errorShut !== `${activeId ?? ''}:${detail}` ? detail : null;
  const shownRows = busy ? view.filter((row) => row.state !== 'waiting') : view;
  const copy = (): void => {
    const text = trial?.claim?.sentence ?? answer ?? '';
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    });
  };
  const workedMs = rows.reduce((total, row) => total + (row.ms ?? 0), 0);
  const workShown = workOpen ?? busy;

  return (
    <section
      className={idle ? 'station loop-station is-idle' : 'station loop-station'}
      aria-labelledby="loop-title"
      data-station-body="loop"
      data-loop-phase={phase}
      {...stateAttributes(state)}
    >
      <div className={idle ? 'station-head loop-head' : 'station-head loop-head vh'}>
        {/* The mark at the top of an empty Home: the one place Home is a brand and not a form. */}
        {idle ? (
          <div className="loop-empty-frame" data-loop-empty-frame>
            <KeplerMark size={112} title="" className="loop-empty-mark" />
          </div>
        ) : null}
        <h1
          className="station-title"
          id="loop-title"
          title={idle ? 'Describe a task. Kepler plans it, runs it in simulation, and writes a claim anyone can check.' : undefined}
        >
          {idle ? (greetName === '' ? 'What should the robot learn?' : `Hi ${greetName}, what should the robot learn?`) : STATION.title}
        </h1>
        {idle ? <p className="loop-lede k-visually-hidden">Describe a task. Kepler plans it, runs it in simulation, and writes a claim anyone can check.</p> : null}
        {idle || state === null ? null : (
          <span className="surface-state" data-loop-state-word={state}>
            {SURFACE_STATES[state].word}
          </span>
        )}
      </div>

      <form className="loop-ask" onSubmit={run} data-loop-form>
        {/* After Cursor's and Antigravity's error card: above the composer, one line, Retry, close. */}
        {failure === null ? null : (
          <div className="loop-error" role="alert" data-loop-error data-tone={wasStopped(failure) ? 'stopped' : 'failed'}>
            <div className="loop-error-text">
              <p className="loop-error-title">{wasStopped(failure) ? 'Stopped' : 'Run failed'}</p>
              <p className="loop-error-line" data-loop-detail title={failure}>
                {failure}
              </p>
            </div>
            <button type="button" className="loop-error-retry" data-loop-retry onClick={() => retryActive()}>
              <RotateCw size={12} strokeWidth={2} aria-hidden="true" />
              Retry
            </button>
            <button
              type="button"
              className="loop-error-close"
              aria-label="Dismiss"
              onClick={() => setErrorShut(`${activeId ?? ''}:${failure}`)}
            >
              <X size={14} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        )}
        {queued === null ? null : (
          <div className="loop-queued" data-loop-queued>
            <span className="loop-queued-tag">Queued</span>
            <span className="loop-queued-text" title={queued}>
              {queued}
            </span>
            <button type="button" className="loop-queued-remove" aria-label="Remove from queue" onClick={() => useLoopRun.getState().queue(null)}>
              <X size={12} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        )}
        {/* Antigravity's composer: a dark tray with the context on top, the lighter card inside it. */}
        <div className="loop-tray" data-loop-tray>
        <div className="loop-context" data-loop-context>
          <button type="button" className="loop-context-pill" onClick={() => void openFolderFlow()} title={contextRoot ?? "Open a folder"}>
            <FolderOpen size={13} strokeWidth={1.75} aria-hidden="true" />
            <span>{contextRoot == null ? "No project" : (contextRoot.split('/').filter(Boolean).pop() ?? contextRoot)}</span>
            <ChevronDown size={12} strokeWidth={1.75} aria-hidden="true" />
          </button>
          {contextRoot === null && tailored?.simDemos === true ? (
            <span className="loop-context-pill is-quiet" title="The sample arm a sentence runs on until you open a project">
              <Bot size={13} strokeWidth={1.75} aria-hidden="true" />
              <span>{robotName ?? 'SO-101'}</span>
            </span>
          ) : null}
        </div>
        <div className="loop-command">
          <input
            id="loop-sentence"
            ref={field}
            className="loop-input"
            data-loop-sentence
            aria-label="what should the robot do"
            value={sentence}
            placeholder={
              intent === 'ask'
                ? 'Ask about your runs, takes and code, or / for a skill'
                : idle
                  ? 'Describe a task for the robot'
                  : queueing
                    ? 'Queue the next task'
                    : 'Describe another task'
            }
            spellCheck={false}
            autoComplete="off"
            role="combobox"
            aria-expanded={slashSkills !== null}
            aria-controls={slashSkills !== null ? 'loop-slash' : undefined}
            aria-activedescendant={slashSkills?.[slashAt] === undefined ? undefined : `loop-slash-${slashSkills[slashAt].id}`}
            onChange={(event) => {
              setSentence(event.target.value);
              setSlashAt(0);
            }}
            onKeyDown={(event) => {
              if (slashSkills === null) return;
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                const step = event.key === 'ArrowDown' ? 1 : -1;
                setSlashAt((at) => (slashSkills.length === 0 ? 0 : (at + step + slashSkills.length) % slashSkills.length));
              } else if ((event.key === 'Enter' || event.key === 'Tab') && slashSkills[slashAt] !== undefined) {
                event.preventDefault();
                pickSkill(slashSkills[slashAt]);
              } else if (event.key === 'Escape') {
                event.preventDefault();
                setSentence('');
              }
            }}
          />
          {slashSkills !== null ? <SkillMenu skills={slashSkills} current={slashAt} onPick={pickSkill} onHover={setSlashAt} {...(isMention ? { label: 'Mention', sigil: '@' } : {})} /> : null}
          <div className="loop-command-bar">
            <button
              type="button"
              className="loop-add"
              aria-label="Add context"
              title="Add context: open a folder or a dataset"
              onClick={() => (contextRoot == null ? void openFolderFlow() : setStation('data'))}
            >
              <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
            </button>
            {/* One composer, two intents, as Cursor's Agent and Ask share one box. */}
            <div className="loop-intent" role="radiogroup" aria-label="What the composer does" data-loop-intent={intent}>
              {(['run', 'ask'] as const).map((one) => (
                <button
                  key={one}
                  type="button"
                  role="radio"
                  aria-checked={intent === one}
                  className={`loop-intent-option${intent === one ? ' is-on' : ''}`}
                  data-loop-intent-option={one}
                  title={one === 'run' ? 'Run the sentence as a task in simulation' : 'Ask the agent about your runs, takes and code'}
                  onClick={() => {
                    useLoopRun.getState().chooseIntent(one);
                    field.current?.focus();
                  }}
                >
                  {one === 'run' ? 'Run' : 'Ask'}
                </button>
              ))}
            </div>
            {intent === 'ask' ? (
              <>
                <button
                  type="button"
                  className="loop-model-pill"
                  data-loop-model
                  title="Choose the agent's model in Settings › Models"
                  onClick={() => window.dispatchEvent(new CustomEvent('kepler:open-settings', { detail: { section: 'settings-model' } }))}
                >
                  <span>{askModel ?? 'No model'}</span>
                  <ChevronUp size={12} strokeWidth={1.75} aria-hidden="true" />
                </button>
                {/*
                  One question, four jobs: the dataset, the simulation, the measurement and the patch.
                  The coordinator gives each its own remit and shares one budget; a lane that is not
                  wanted is simply not planned. Off by default, because one answer is the usual case.
                */}
                <button
                  type="button"
                  className="loop-model-pill loop-lanes"
                  data-loop-lanes={lanes ? 'on' : 'off'}
                  aria-pressed={lanes}
                  title={lanes ? 'Four lanes, two at a time: data curator, simulation auditor, evaluation judge, patch architect' : 'Ask one agent; press to ask four lanes instead'}
                  onClick={() => setLanes((current) => !current)}
                >
                  <span>{lanes ? '4 lanes' : '1 lane'}</span>
                </button>
              </>
            ) : null}
            <div className="loop-mode" data-loop-mode={mode} role="radiogroup" aria-label="which world the loop measures in" hidden={intent === 'ask'}>
              <div className="loop-mode-pair">
                {MODES.map((option) => {
                  const cost = costs[option.id];
                  const refused = cost?.refusal != null;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="radio"
                      aria-checked={mode === option.id}
                      className={`loop-mode-button${mode === option.id ? ' is-on' : ''}`}
                      data-loop-mode-option={option.id}
                      data-loop-mode-state={mode === option.id ? 'on' : 'off'}
                      data-loop-mode-refused={refused ? 'yes' : 'no'}
                      data-loop-mode-ms={cost?.expectedMs === null || cost?.expectedMs === undefined ? 'none' : String(cost.expectedMs)}
                      disabled={refused}
                      title={cost?.refusal ?? option.note}
                      onClick={() => useLoopRun.getState().chooseMode(option.id)}
                    >
                      <span className="loop-mode-name">{option.name}</span>
                      <span className="loop-mode-cost" data-loop-cost={option.id}>
                        {refused || cost === undefined || cost.expectedMs === null ? '' : `~${elapsedLabel(cost.expectedMs)}`}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="vh" data-loop-mode-note>
                {costs[mode]?.refusal ?? MODES.find((option) => option.id === mode)?.note}
              </p>
            </div>
            {((intent === 'run' && queueing) || (intent === 'ask' && agentAnswering)) && sentence.trim() === '' ? (
              <button
                type="button"
                className="loop-run loop-stop"
                data-loop-stop
                aria-label="Stop"
                title={intent === 'ask' ? 'Stop the answer' : 'Stop this run'}
                onClick={() => (intent === 'ask' ? window.dispatchEvent(new CustomEvent(AGENT_STOP)) : stopRun())}
              >
                <span className="loop-stop-square" aria-hidden="true" />
                <span className="vh">Running</span>
              </button>
            ) : (
            <button
              type="submit"
              className="loop-run"
              data-loop-run
              aria-label={intent === 'ask' ? 'Ask' : queueing ? (sentence.trim() === '' ? 'Running' : 'Queue') : 'Run'}
              title={queueing && sentence.trim() !== '' ? 'Queue: starts when this run ends' : undefined}
              disabled={sentence.trim() === ''}
            >
              {queueing && sentence.trim() === '' ? <span className="loop-run-spin" aria-hidden="true" /> : (
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M8 13V3M3.5 7.5 8 3l4.5 4.5" />
                </svg>
              )}
              <span className="vh">{queueing ? (sentence.trim() === '' ? 'Running' : 'Queue') : 'Run'}</span>
            </button>
            )}
          </div>
        </div>
        </div>

        {/* After OpenHands' home launcher: the ways in as rounded chips under the composer. */}
        {idle ? (
          <div className="loop-launchers" data-loop-launchers>
            <button type="button" className="loop-launcher" data-loop-launcher="folder" onClick={() => void openFolderFlow()}>
              <FolderOpen size={14} strokeWidth={1.75} />
              Open folder
            </button>
            <button type="button" className="loop-launcher" data-loop-launcher="dataset" onClick={() => setStation('data')}>
              <Database size={14} strokeWidth={1.75} />
              Open dataset
            </button>
          </div>
        ) : null}
        {result === null ? (
          <section className="loop-try" data-loop-try aria-label="Examples">
            <p className="loop-try-label">Start from an example</p>
            <div className="loop-try-cards" role="list">
              {tailored !== null && intent !== 'ask' ? (
                <>
                  {(tailored.simDemos ? tailored.cards.slice(0, 2) : tailored.cards).map((card) => (
                    <StackCard key={card} card={card} onOpen={openOn} />
                  ))}
                  {examples.map((example) => {
                    const Glyph = EXAMPLE_GLYPHS[example.glyph] ?? Hand;
                    return (
                      <button key={example.id} type="button" role="listitem" className="loop-chip loop-card" data-loop-chip={example.id} onClick={() => fill(example.sentence)}>
                        <span className="loop-card-icon" aria-hidden="true">
                          <Glyph size={16} strokeWidth={1.6} />
                        </span>
                        <span className="loop-card-title">{example.title}</span>
                        <span className="loop-card-line">{example.sentence}</span>
                        {/* B8: a bring-up request names a physical arm, so the chip says it is unverified there. */}
                        {example.id === 'ros2-bringup' ? <StandInBadge detail="The request itself has not been run against a physical arm." /> : null}
                        {example.id === 'isaac-newton' ? <StandInBadge detail="Newton was exercised as a request and a stack stand-in; no Newton job has run on a cluster from this build." /> : null}
                        {example.id === 'isaac-cosmos' ? <StandInBadge detail="Cosmos was exercised as a request and a stack stand-in; no Cosmos render job has run on a cluster from this build." /> : null}
                      </button>
                    );
                  })}
                </>
              ) : null}
              {/* K31 (DX-D3): the first card is a real result, not a sentence to try. */}
              {intent === 'ask' || tailored !== null ? null : (
                <button
                  type="button"
                  role="listitem"
                  className="loop-chip loop-card"
                  data-loop-example="real-model-test"
                  title="Real runs on a free Kaggle T4: lerobot/diffusion_pusht on PushT (50 episodes, every video, simulator faults counted apart), and pi0 served by a real openpi server, driven by Kepler on gym-aloha. Your own model server or checkpoint runs the same way."
                  onClick={() => {
                    try { localStorage.setItem('kepler:seen-example', 'yes'); } catch { /* private mode */ }
                    setStation('evaluate');
                  }}
                >
                  <span className="loop-card-icon" aria-hidden="true">
                    <Gauge size={16} strokeWidth={1.6} />
                  </span>
                  <span className="loop-card-title">Test a model</span>
                  <span className="loop-card-line">real runs: Diffusion Policy on PushT, pi0 on openpi</span>
                </button>
              )}
              {/* K31: robotics teams record in ROS 2; one click opens real MCAP recordings, ranked worst first. */}
              {intent === 'ask' || tailored !== null || typeof window === 'undefined' || typeof window.kepler?.exampleDatasets !== 'function' ? null : (
                <button
                  type="button"
                  role="listitem"
                  className="loop-chip loop-card"
                  data-loop-example="ros2-recording"
                  title="Eight ROS 2 recordings (MCAP: joint states, arm commands and a camera drawn from the joints). Kepler ranks them for idle time, shaky motion and frozen joints, worst first. Your own .mcap, HDF5 or RLDS folders open the same way."
                  onClick={() => {
                    void window.kepler!.exampleDatasets!().then((found) => {
                      const ros = found.find((one) => one.name.startsWith('ros2'));
                      if (ros === undefined) return;
                      setStation('data');
                      void useKeplerStore.getState().openDataset(ros.path);
                    });
                  }}
                >
                  <span className="loop-card-icon" aria-hidden="true">
                    <Radio size={16} strokeWidth={1.6} />
                  </span>
                  <span className="loop-card-title">Open a ROS 2 recording</span>
                  <span className="loop-card-line">eight arm takes with a camera, ranked worst first</span>
                </button>
              )}
              {(intent === 'ask' ? QUESTIONS : tailored !== null ? [] : examples).map((example) => {
                const Glyph = 'Glyph' in example ? example.Glyph : (EXAMPLE_GLYPHS[example.glyph] ?? Hand);
                return (
                  <button
                    key={example.id}
                    type="button"
                    role="listitem"
                    className="loop-chip loop-card"
                    data-loop-chip={example.id}
                    onClick={() => fill(example.sentence)}
                  >
                    <span className="loop-card-icon" aria-hidden="true">
                      <Glyph size={16} strokeWidth={1.6} />
                    </span>
                    <span className="loop-card-title">{example.title}</span>
                    <span className="loop-card-line">{example.sentence}</span>
                    {example.id === 'ros2-bringup' ? <StandInBadge detail="The request itself has not been run against a physical arm." /> : null}
                    {example.id === 'isaac-newton' ? <StandInBadge detail="Newton was exercised as a request and a stack stand-in; no Newton job has run on a cluster from this build." /> : null}
                    {example.id === 'isaac-cosmos' ? <StandInBadge detail="Cosmos was exercised as a request and a stack stand-in; no Cosmos render job has run on a cluster from this build." /> : null}
                  </button>
                );
              })}
            </div>
          </section>
        ) : null}
      </form>

      {idle ? (
        <>
          <RecentWork
            iterations={iterations}
            onOpen={(one) => {
              setIteration(one.id);
              setStation('evaluate');
            }}
          />
        </>
      ) : null}

      {asking ? (
        <div className="loop-thread" data-loop-thread="ask">
          <OperationPane variant="thread" />
          <div ref={threadEnd} className="loop-thread-end" aria-hidden="true" />
        </div>
      ) : null}

      {idle || asking ? null : (
      <div className="loop-thread" data-loop-thread>
        {asked === null ? null : (
          <p className="loop-you" data-loop-you>
            {asked}
          </p>
        )}
        <article className="loop-reply" aria-label="Kepler's reply">
          <p className="loop-reply-from">Kepler</p>
      {answer === null || result !== null || phase !== 'refused' ? null : (
        <p className="loop-answer" data-loop-answer={phase} data-loop-refusal={phase === 'refused' ? 'yes' : 'no'}>
          {answer}
        </p>
      )}
      {detail === null || phase === 'failed' ? null : (
        <p className="loop-answer" data-loop-detail role="alert">
          {detail}
        </p>
      )}

        <div className="loop-body">
          {rows.length === 0 && !busy ? null : (
          <details
            className="loop-steps-column loop-work"
            open={workShown}
            onToggle={(event) => {
              const next = (event.currentTarget as HTMLDetailsElement).open;
              if (next !== workShown) setWorkOpen(next);
            }}
          >
            <summary className="loop-column-head">
              {busy ? <span className="loop-work-shimmer">Working</span> : <span>Worked for {elapsedLabel(workedMs)}</span>}
              <span className="loop-column-count" data-loop-progress>
                {ranCount}/{view.length}
              </span>
              <span className="loop-work-unit">steps</span>
            </summary>
            <ol className="loop-steps" data-loop-steps>
              {shownRows.map((row) => (
                <li key={row.step} className="loop-step" data-loop-step={row.step} data-state={row.state}>
                  <span className="loop-step-node" aria-hidden="true" />
                  <div className="loop-step-body">
                    <p className="loop-step-head">
                      <span className="loop-step-name">{row.step}</span>
                      <span className="loop-step-state" data-loop-state={row.state}>
                        {stateWord(row, claim, STATE_WORD)}
                      </span>
                      {row.note === null ? null : (
                        <span className="loop-tag" data-loop-note={row.note}>
                          {row.note}
                        </span>
                      )}
                      <span className="loop-step-clock" data-loop-ms={row.ms === null ? 'none' : String(row.ms)}>
                        {row.ms === null ? (row.state === 'running' ? elapsedLabel(elapsed) : '') : stepClock(row.ms)}
                      </span>
                    </p>
                    {row.sentence === null ? null : <p className="loop-step-sentence" data-loop-row-sentence title={row.sentence}>{row.sentence}</p>}
                  </div>
                </li>
              ))}
            </ol>
          </details>
          )}

          <div className="loop-result-column">
            {result === null ? (
              <div className="loop-absent" data-loop-result="none">
                <SceneSketch
                  sentence={asked ?? (sentence === '' ? PLACEHOLDER : sentence)}
                  example={asked === null && sentence === ''}
                  arm={tailored?.simDemos === true ? 'SO-101' : 'reference arm'}
                />
              </div>
            ) : (
              <section className="loop-result" data-loop-result="present" aria-label="the result">
                <p className="loop-hero-label">Held-out success</p>
                <div className="loop-hero">
                  <p className="loop-value" data-loop-rate={result.rate.rate}>
                    <span className="loop-rate">{pct(result.rate.rate)}</span>
                  </p>
                  <p className="loop-interval" data-loop-interval>
                    {pct(result.rate.low)} to {pct(result.rate.high)}
                  </p>
                </div>

                <p className="loop-what" data-loop-what data-loop-floor={what?.floor === true ? 'yes' : 'no'}>
                  {what?.text}
                </p>

                <dl className="loop-kv">
                  {paired === null ? null : (
                    <div data-loop-paired={paired.difference} aria-label={paired.sentence}>
                      <dt>vs scripted</dt>
                      <dd className="loop-paired-value">
                        {paired.difference > 0 ? '+' : ''}
                        {(paired.difference * 100).toFixed(1)} pp
                      </dd>
                    </div>
                  )}
                  <div>
                    <dt>Policy</dt>
                    <dd className="loop-policy" data-loop-policy={result.policy.kind}>
                      {result.policy.name}
                    </dd>
                  </div>
                  <div>
                    <dt>Measured in</dt>
                    <dd className="loop-mode-ran" data-loop-result-mode={result.mode}>
                      {result.mode === 'physics' ? result.environment.simulator : 'kinematic playback'}
                    </dd>
                  </div>
                </dl>

                <details className="loop-more">
                  <summary>Method and labels</summary>
                  <p className="loop-method" data-loop-method>
                    {result.rate.successes} of {result.rate.trials} held-out episodes · {result.rate.method} at{' '}
                    {(result.rate.confidence * 100).toFixed(0)}%
                    {result.rate.clustered === null
                      ? ' · no cluster interval'
                      : ` · over ${result.rate.clustered.clusters} scenes ${pct(result.rate.clustered.low)}–${pct(result.rate.clustered.high)}, design effect ${result.rate.clustered.designEffect.toFixed(2)}`}
                  </p>
                  {paired === null ? null : (
                    <p className="loop-paired-meta">
                      vs scripted · [{pct(paired.low)}, {pct(paired.high)}] · p{' '}
                      {paired.p < 0.0001 ? '< 0.0001' : paired.p.toFixed(4)}
                    </p>
                  )}
                  <dl className="loop-labels">
                    {honestyOf(result).map((label) => (
                      <div className="loop-label-row" key={label.id} data-loop-label={label.id}>
                        <dt>{label.name}</dt>
                        <dd>{label.sentence}</dd>
                      </div>
                    ))}
                  </dl>
                  {result.comparisons.length === 0 ? null : (
                    <ul className="loop-comparisons">
                      {result.comparisons.map((comparison) => (
                        <li key={comparison.label} data-loop-comparison={comparison.survives ? 'survives' : 'consistent'}>
                          {comparison.label}: {comparison.difference.toFixed(3)} [{comparison.low.toFixed(3)},{' '}
                          {comparison.high.toFixed(3)}] · Holm {comparison.corrected.toFixed(3)} ·{' '}
                          {comparison.survives ? 'survives the family' : 'consistent, no action'}
                        </li>
                      ))}
                    </ul>
                  )}
                </details>
              </section>
            )}

            {result === null && failures.length === 0 ? null : (
              <section className="loop-failures" data-loop-failures={String(failures.length)} aria-label="the failures">
                <p className="loop-column-head">
                  Failures
                  <span className="loop-column-count">{failures.length === 0 ? 'none' : String(failures.length)}</span>
                </p>
                {audit === null ? null : (
                  <p className="loop-audit" data-loop-audit={audit.flags.length}>
                    {audit.sentence}
                  </p>
                )}
                {failures.length === 0 ? (
                  <p className="loop-empty" data-loop-failure="none">
                    {failureRow ?? 'No failures grouped yet'}
                  </p>
                ) : (
                  failures.slice(0, 3).map((group) => (
                    <article className="loop-failure" key={`${group.cause}-${group.example.episode}`} data-loop-failure={group.example.episode}>
                      <p className="loop-failure-cause">{group.cause}</p>
                      <p className="loop-failure-fact">
                        {group.count} of the failures ({Math.round(group.shareOfFailures * 100)}%) · episode{' '}
                        {group.example.episode}, frame {group.example.frame}, {group.example.joint} at{' '}
                        {group.example.jointValue.toFixed(2)} · {group.example.camera}
                        {group.example.cameraRecorded ? '' : ', not recorded in this run'}
                      </p>
                      <p className="loop-failure-detail">{group.example.detail}</p>
                    </article>
                  ))
                )}
              </section>
            )}

            {claim === null ? null : (
              <section className="loop-claim" data-loop-claim={claimState(claim)} aria-label="the claim">
                <div className="loop-cert-head">
                  <span className="loop-cert-title">Claim</span>
                  <span className="loop-cert-state" data-loop-claim-state={claimState(claim)}>
                    {claimState(claim) === 'verified' ? 'Verified' : claimState(claim) === 'unsigned' ? 'Unsigned' : 'Not verified'}
                  </span>
                </div>
                <p className="loop-claim-sentence" data-loop-claim-sentence>
                  {claim.sentence}
                </p>
                {claimState(claim) === 'unsigned' ? (
                  <button type="button" className="loop-sign" data-loop-sign onClick={() => void sign()}>
                    Sign claim
                  </button>
                ) : null}
                {signature === null ? null : (
                  <p className="loop-claim-sentence" data-loop-signed>
                    {signature.verify === null ? '' : `${signature.verify} · `}
                    {signature.sentence}
                  </p>
                )}
                <details className="loop-more">
                  <summary>Claim file</summary>
                  <p className="loop-claim-file" data-loop-claim-path title={claim.path}>
                    {claim.path === ''
                      ? 'no claim file was written'
                      : claim.path.split('/').pop()?.replace(/(^.{20}).*(.{8}\.json)$/, '$1\u2026$2') ?? claim.path}
                  </p>
                  <p className="loop-claim-pins">
                    {claim.pins} pins · missing: {claim.missing.length === 0 ? 'none' : claim.missing.join(', ')}
                  </p>
                  <pre className="loop-verify" data-loop-verify>
                    {claim.verify ?? 'the verifier printed no verdict'}
                  </pre>
                  {claimState(claim) === 'unsigned' ? (
                    <p className="loop-unsigned" data-loop-unsigned>
                      {UNSIGNED}
                    </p>
                  ) : null}
                </details>
              </section>
            )}
          </div>
        </div>
        {result === null && answer === null ? null : (
          <div className="loop-actions" data-loop-actions>
            <button type="button" className="loop-action" onClick={copy} aria-label={copied ? 'Copied' : 'Copy'} title={copied ? 'Copied' : 'Copy the answer'}>
              {copied ? (
                <Check key="done" data-swap size={13} strokeWidth={2} aria-hidden="true" />
              ) : (
                <Copy key="copy" data-swap size={13} strokeWidth={1.75} aria-hidden="true" />
              )}
            </button>
            {result === null ? null : (
              <button
                type="button"
                className="loop-action loop-action-text"
                data-loop-review
                title="Open the method, labels and claim file"
                onClick={(event) => {
                  const reply = event.currentTarget.closest('.loop-reply');
                  reply?.querySelectorAll<HTMLDetailsElement>('.loop-more').forEach((more) => {
                    more.open = true;
                  });
                  reply?.querySelector('.loop-claim, .loop-result')?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
                }}
              >
                Evidence
              </button>
            )}
            {startedAt === null ? null : <span className="loop-action-time">{ago(startedAt)}</span>}
          </div>
        )}
        </article>
        <div ref={threadEnd} className="loop-thread-end" aria-hidden="true" />
      </div>
      )}

      {asked === null || trial === null ? null : (
        <p className="loop-foot" data-loop-asked>
          Last run {elapsedLabel(trial.wallClock.ms)} · {asked}
        </p>
      )}
    </section>
  );
}

/** Launch plan: the example cards a person's stack gets first; each opens something real. */
const STACK_CARDS: Readonly<Record<HomeCard, { readonly title: string; readonly line: string; readonly hint: string; readonly Glyph: typeof Gauge }>> = {
  'real-model-test': { title: 'Test a model', line: 'real runs: Diffusion Policy on PushT, pi0 on openpi', hint: 'Real runs on a free Kaggle T4, every episode with its video and an honest interval. Your own checkpoint or model server runs the same way.', Glyph: Gauge },
  'ros2-recording': { title: 'Open a ROS 2 recording', line: 'eight arm takes with a camera, ranked worst first', hint: 'Eight ROS 2 recordings (MCAP): joint states, commands and a camera. Your own .mcap folders open the same way.', Glyph: Radio },
  'bad-episodes': { title: 'Find bad episodes', line: 'your dataset, any format, worst first', hint: 'LeRobot, ROS 2 bags, HDF5, RLDS or Zarr: every episode ranked for hesitation, frozen joints, jerky motion, dropouts and clipped commands.', Glyph: ScanSearch },
  'served-model': { title: 'Test your model server', line: 'openpi or GR00T, on a simulator you pick', hint: 'Kepler connects to a policy you already serve and runs it on a gymnasium simulator, with the same starts every time.', Glyph: Server },
  'import-results': { title: 'Import eval results', line: 'Isaac Lab-Arena, Inspect or any eval', hint: 'Score results your own eval wrote (kepler_rows.jsonl, an Arena experiment, an Inspect log) with honest intervals, and compare runs episode by episode.', Glyph: FileInput },
  'watch-run': { title: 'Watch a training run', line: 'each new checkpoint tested against the last', hint: 'Kepler tests every checkpoint a run writes on the same episodes, beside its loss, and says when one got worse.', Glyph: LineChart },
};

function StackCard({ card, onOpen }: { readonly card: HomeCard; readonly onOpen: (station: 'evaluate' | 'train' | 'data', selector: string | null) => void }): JSX.Element {
  const copy = STACK_CARDS[card];
  const open = (): void => {
    if (card === 'real-model-test') {
      try { localStorage.setItem('kepler:seen-example', 'yes'); } catch { /* private mode */ }
      onOpen('evaluate', null);
    } else if (card === 'ros2-recording') {
      void window.kepler?.exampleDatasets?.().then((found) => {
        const ros = found.find((one) => one.name.startsWith('ros2'));
        if (ros === undefined) return;
        onOpen('data', null);
        void useKeplerStore.getState().openDataset(ros.path);
      });
    } else if (card === 'bad-episodes') {
      onOpen('data', '[data-way="open-folder"]');
    } else if (card === 'served-model') {
      onOpen('evaluate', '[data-model-test-open]');
    } else if (card === 'import-results') {
      onOpen('evaluate', '[data-model-test-import]');
    } else {
      onOpen('train', '[data-watch]');
    }
  };
  return (
    <button type="button" role="listitem" className="loop-chip loop-card" data-loop-example={card} title={copy.hint} onClick={open}>
      <span className="loop-card-icon" aria-hidden="true">
        <copy.Glyph size={16} strokeWidth={1.6} />
      </span>
      <span className="loop-card-title">{copy.title}</span>
      <span className="loop-card-line">{copy.line}</span>
    </button>
  );
}
