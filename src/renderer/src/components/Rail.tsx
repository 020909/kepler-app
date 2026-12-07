import { SidebarToggle } from './SidebarToggle';
import { useEffect, useMemo, useState, type JSX } from 'react';
import { STATIONS, type StationId } from '@renderer/design/shell';
import { shortcutForStation } from '@renderer/design/shortcuts';
import { availabilityOf, availabilityStateOf } from '@renderer/design/availability';
import { openRoot, useKeplerStore } from '@renderer/state/store';
import { useReports, type PipKind } from '@renderer/state/reports';
import { useSelection } from '@renderer/state/selection';
import { StationGlyph } from './Glyphs';
import { KeplerMark } from './KeplerMark';
import { rateLine } from '../../../shared/iteration';
import { ArrowLeft, ArrowRight, Check, ChevronRight, ListFilter, Plus, X } from 'lucide-react';
import { useAgentActivity } from '@renderer/state/agent-activity';
import { AccountChip } from './AccountChip';
import { useLoopRun, type LoopTask } from '@renderer/state/loop-run';
import { goBack, goForward, useStationHistory } from '@renderer/state/history';
import { ago } from '../stations/loop/loop';
import { openFolderFlow } from '@renderer/state/open-folder';
import { useWorkbench } from '@renderer/state/workbench';
import { useModelTests } from '../stations/compare/ModelTest';
import { FINAL_STATES } from '../../../shared/model-test';
import { useStationOrder } from '@renderer/state/station-order';
import { PresetKpis } from './PresetKpis';

/** The stations under More (K31, M6): reachable, out of the way until they are the page you are on. */
const FOLDED: ReadonlySet<StationId> = new Set<StationId>(['project', 'record', 'visualise', 'replay']);
/** The four in view under Home, in the order the work runs: data, train, evaluate, then the code. */
const PRIMARY: readonly StationId[] = ['data', 'train', 'evaluate', 'code'];

/**
 * The rail: the loop first, then the six stations it composes. Labels are not decoration —
 * a glyph a person has to learn is a glyph they avoid.
 */
const START_DISMISSED = 'kepler.gettingStarted.dismissed';
const MORE_OPEN = 'kepler.rail.moreOpen';
const START_OPEN = 'kepler.gettingStarted.open';

export function Rail(): JSX.Element {
  const station = useKeplerStore((state) => state.station);
  const setStation = useKeplerStore((state) => state.setStation);
  const fossils = useKeplerStore((state) => state.fossils);
  const dataset = useKeplerStore((state) => state.dataset);
  const verdicts = useKeplerStore((state) => state.verdicts);
  const { selected, iterations } = useSelection();
  const setIteration = useKeplerStore((state) => state.setIteration);
  const pips = useReports((state) => state.pips);
  const modelTestRuns = useModelTests().runs;
  const liveTests = useMemo(() => modelTestRuns.filter((run) => !FINAL_STATES.includes(run.state)).slice(0, 3), [modelTestRuns]);
  const [raised, setRaised] = useState<StationId | null>(null);
  const stationOrder = useStationOrder((state) => state.order);

  const availability = useMemo(
    () => availabilityStateOf({ fossils, dataset, verdicts }, selected ?? null),
    [fossils, dataset, verdicts, selected],
  );
  const shown = raised === null ? null : availabilityOf(raised, availability);

  useEffect(() => {
    if (raised === null) return;
    if (availabilityOf(raised, availability).live) setRaised(null);
  }, [raised, availability]);

  const renderStation = (candidate: (typeof STATIONS)[number]): JSX.Element => {
    const one = availabilityOf(candidate.id, availability);
    const pip: PipKind | undefined = pips[candidate.id];
    return (
      <button
        key={candidate.id}
        type="button"
        className={candidate.id === 'loop' ? 'rail-station rail-station-primary' : 'rail-station'}
        aria-current={candidate.id === station}
        aria-label={candidate.title}
        aria-keyshortcuts={
          // The product's own spelling for an accelerator, the way the palette's button carries
          // `Meta+K Control+K`: a bare digit is not what opens a station, and saying it was would
          // be a shortcut that does nothing.
          shortcutForStation(candidate.id) === undefined
            ? undefined
            : `Meta+${String(shortcutForStation(candidate.id))} Control+${String(shortcutForStation(candidate.id))}`
        }
        aria-disabled={one.live ? undefined : true}
        data-station={candidate.id}
        data-live={one.live ? 'yes' : 'no'}
        data-pip={pip ?? 'none'}
        title={one.reason ?? candidate.title}
        onClick={() => setStation(candidate.id)}
        onMouseEnter={() => setRaised(one.live ? null : candidate.id)}
        onMouseLeave={() => setRaised((current) => (current === candidate.id ? null : current))}
        onFocus={() => setRaised(one.live ? null : candidate.id)}
        onBlur={() => setRaised((current) => (current === candidate.id ? null : current))}
      >
        <StationGlyph station={candidate.id} />
        <span className="rail-label">{candidate.title}</span>
        {pip === undefined ? null : <span className="rail-pip" data-rail-pip={pip} />}
      </button>
    );
  };

  /** More remembers whether it was left open, across windows. */
  const [moreOpen, setMoreOpenState] = useState(() => {
    try {
      return window.localStorage.getItem(MORE_OPEN) === 'yes';
    } catch {
      return false;
    }
  });
  const setMoreOpen = (open: boolean): void => {
    setMoreOpenState(open);
    try {
      window.localStorage.setItem(MORE_OPEN, open ? 'yes' : 'no');
    } catch {
      // A refused store keeps the choice for this window only.
    }
  };
  const moreShown = moreOpen || FOLDED.has(station);
  const agent = useAgentActivity();
  const primary = STATIONS.find((candidate) => candidate.id === 'loop');
  const rest = STATIONS.filter((candidate) => candidate.id !== 'loop');
  const root = useKeplerStore((state) => openRoot(state));
  const folder = root === null ? null : (root.split('/').filter(Boolean).pop() ?? root);

  const workbenchRoot = useWorkbench((state) => state.root);
  /** Once a project or dataset is open, the checklist folds to its summary so it cannot take the sidebar. */
  /** Getting started can be put away for good; the choice outlives the window. */
  const [startDismissed, setStartDismissed] = useState(() => {
    try {
      return window.localStorage.getItem(START_DISMISSED) === 'yes';
    } catch {
      return false;
    }
  });
  /** 7 Dec 2026: the checklist is a one-line pill; it opens on a press and remembers that. */
  const [startOpen, setStartOpen] = useState(() => {
    try {
      return window.localStorage.getItem(START_OPEN) === 'yes';
    } catch {
      return false;
    }
  });
  const setStartOpenPersisted = (open: boolean): void => {
    setStartOpen(open);
    try {
      window.localStorage.setItem(START_OPEN, open ? 'yes' : 'no');
    } catch {
      // A refused store keeps the choice for this window only.
    }
  };
  const dismissStart = (): void => {
    setStartDismissed(true);
    try {
      window.localStorage.setItem(START_DISMISSED, 'yes');
    } catch {
      // A refused store hides it for this window only.
    }
  };
  const tasks = useLoopRun((state) => state.tasks);
  /** Antigravity's display options, reduced to the one that matters here: newest first, or what needs you first. */
  const [taskOrder, setTaskOrder] = useState<'time' | 'status'>('time');
  const orderedTasks = useMemo(() => {
    if (taskOrder === 'time') return tasks;
    const rank = (task: LoopTask): number => (task.id === useLoopRun.getState().runningId ? 0 : task.phase === 'failed' ? 1 : task.phase === 'refused' ? 2 : 3);
    return [...tasks].sort((left, right) => rank(left) - rank(right));
  }, [tasks, taskOrder]);
  const activeId = useLoopRun((state) => state.activeId);
  const runningId = useLoopRun((state) => state.runningId);
  const canBack = useStationHistory((state) => state.back.length > 0);
  const canForward = useStationHistory((state) => state.forward.length > 0);
  const steps = [
    /** K31 (DX-D3): one click from a fresh install to a real result, a model test run on a Kaggle T4. */
    {
      id: 'example',
      label: 'See a real model test',
      done: modelTestRuns.length > 0 || (typeof localStorage !== 'undefined' && localStorage.getItem('kepler:seen-example') === 'yes'),
      act: () => {
        try { localStorage.setItem('kepler:seen-example', 'yes'); } catch { /* private mode: the step simply stays open */ }
        setStation('evaluate');
      },
    },
    { id: 'folder', label: 'Open a folder', done: root !== null || workbenchRoot !== null, act: () => void openFolderFlow() },
    {
      id: 'task',
      label: 'Run a first task',
      done: iterations.length > 0 || tasks.length > 0,
      act: () => {
        setStation('loop');
        window.setTimeout(() => document.querySelector<HTMLInputElement>('.loop-input')?.focus(), 0);
      },
    },
    { id: 'dataset', label: 'Open a dataset', done: dataset.status !== 'idle', act: () => setStation('data') },
  ];

  return (
    <nav className="rail" aria-label="Stations">
      <div className="rail-head">
        <button type="button" className="rail-home-link" data-rail-home title="Go to Home" onClick={() => setStation('loop')}>
          <KeplerMark size={20} small title="" className="rail-logo" />
          <span className="rail-brand">
            <span className="rail-wordmark">Kepler</span>
            {folder === null ? null : (
              <span className="rail-folder" title={root ?? undefined}>
                {folder}
              </span>
            )}
          </span>
        </button>
        <span className="rail-nav">
          <button type="button" className="rail-nav-button" aria-label="Back" title="Back ⌘[" disabled={canBack === false} onClick={goBack}>
            <ArrowLeft size={14} strokeWidth={1.75} aria-hidden="true" />
          </button>
          <button type="button" className="rail-nav-button" aria-label="Forward" title="Forward ⌘]" disabled={canForward === false} onClick={goForward}>
            <ArrowRight size={14} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </span>
        <SidebarToggle className="rail-toggle" />
      </div>
      <button
        type="button"
        className="rail-new"
        data-rail-new
        aria-label="New task"
        title="New task ⌘N"
        aria-keyshortcuts="Meta+N Control+N"
        onClick={() => {
          useLoopRun.getState().newTask();
          setStation('loop');
          window.setTimeout(() => document.querySelector<HTMLInputElement>('.loop-input')?.focus(), 0);
        }}
      >
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
          <path d="M8 3v10M3 8h10" />
        </svg>
        <span>New task</span>
      </button>
      <div className="rail-scroll" data-rail-scroll>
      {primary === undefined ? null : <div className="rail-stations">{renderStation(primary)}</div>}
      {tasks.length === 0 && liveTests.length === 0 && agent.prompt === null ? null : (
        <>
          <div className="rail-group">
            <span>Tasks</span>
            <span className="rail-group-actions">
              <button
                type="button"
                className="rail-group-action"
                aria-label={taskOrder === 'status' ? 'Sort tasks by time' : 'Sort tasks by status'}
                title={taskOrder === 'status' ? 'Sorted by status' : 'Sorted by time'}
                aria-pressed={taskOrder === 'status'}
                onClick={() => setTaskOrder(taskOrder === 'status' ? 'time' : 'status')}
              >
                <ListFilter size={13} strokeWidth={1.75} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="rail-group-action"
                aria-label="New task"
                title="New task ⌘N"
                onClick={() => {
                  useLoopRun.getState().newTask();
                  setStation('loop');
                  window.setTimeout(() => document.querySelector<HTMLInputElement>('.loop-input')?.focus(), 0);
                }}
              >
                <Plus size={13} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </span>
          </div>
          <div className="rail-tasks" data-rail-tasks={Math.min(tasks.length + liveTests.length + (agent.prompt === null ? 0 : 1), 9)}>
            {agent.prompt === null ? null : (
              <div className="rail-task" data-rail-agent-task data-status={agent.running ? 'running' : 'done'} aria-current={station === 'loop'}>
                <button
                  type="button"
                  className="rail-task-open"
                  onClick={() => {
                    useAgentActivity.getState().set({ unread: false });
                    setStation('loop');
                  }}
                  title={`${agent.prompt} · ${agent.running ? 'Answering' : 'Answered'}`}
                >
                  <span
                    className="rail-task-mark"
                    data-status={agent.running ? 'agent' : 'done'}
                    data-unread={agent.unread ? 'yes' : 'no'}
                    aria-label={agent.running ? 'Answering' : agent.unread ? 'Answered, new' : 'Answered'}
                  />
                  <span className="rail-task-title">{agent.prompt}</span>
                  <span className="rail-task-time">{agent.running ? '' : 'Agent'}</span>
                </button>
              </div>
            )}
            {/* K31: a model test on Kaggle is a task too, with its stage, until it finishes. */}
            {liveTests.map((run) => (
              <div key={run.id} className="rail-task" data-rail-model-test={run.id} data-status="running">
                <button type="button" className="rail-task-open" onClick={() => setStation('evaluate')} title={`${run.request.modelId} · ${run.sentence}`}>
                  <span className="rail-task-mark" data-status="running" data-unread="no" aria-label="Running" />
                  <span className="rail-task-title">{`${run.request.modelId.split('/').pop() ?? run.request.modelId} · ${run.line}`}</span>
                  <span className="rail-task-time" />
                </button>
              </div>
            ))}
            {orderedTasks.slice(0, 8).map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                current={station === 'loop' && task.id === activeId}
                running={task.id === runningId}
                onOpen={() => {
                  useLoopRun.getState().open(task.id);
                  setStation('loop');
                }}
              />
            ))}
          </div>
        </>
      )}
      <p className="rail-group">Workbench</p>
      {/*
        K31 (M6): five places in view (Home above, then Data, Train, Evaluate, Code), as Antigravity
        keeps its frame to a few; Project, Record, Visualise and Replay fold under More, which opens on
        its own when the page you are on is one of them.
      */}
      <div className="rail-stations">
        {[...stationOrder.filter((id) => PRIMARY.includes(id)), ...PRIMARY.filter((id) => !stationOrder.includes(id))]
          .map((id) => rest.find((candidate) => candidate.id === id))
          .filter((candidate): candidate is (typeof STATIONS)[number] => candidate !== undefined)
          .map(renderStation)}
      </div>
      <div className="rail-more" data-rail-more data-open={moreShown ? 'true' : 'false'}>
        <button
          type="button"
          className="rail-group rail-more-toggle"
          data-rail-more-toggle
          aria-label="More"
          title="More"
          aria-expanded={moreShown}
          aria-controls="rail-more-body"
          onClick={() => setMoreOpen(!moreShown)}
        >
          <span>More</span>
          <ChevronRight className="rail-more-chevron" size={14} strokeWidth={1.75} aria-hidden="true" />
        </button>
        <div className="rail-more-body" id="rail-more-body" data-open={moreShown ? 'true' : 'false'} inert={moreShown ? undefined : true}>
          <div className="rail-stations">{rest.filter((candidate) => FOLDED.has(candidate.id)).map(renderStation)}</div>
        </div>
      </div>
      {iterations.length === 0 ? null : (
        <>
          <p className="rail-group">Recent runs</p>
          <div className="rail-runs" data-rail-runs={Math.min(iterations.length, 6)}>
            {iterations.slice(0, 6).map((iteration) => (
              <button
                key={iteration.id}
                type="button"
                className="rail-run"
                data-rail-run={iteration.id}
                aria-current={selected?.id === iteration.id}
                title={iteration.policy ?? iteration.id}
                onClick={() => {
                  setIteration(iteration.id);
                  setStation('evaluate');
                }}
              >
                <span className="rail-run-id">{iteration.id}</span>
                <span className="rail-run-rate">{rateLine(iteration.rate)}</span>
              </button>
            ))}
          </div>
        </>
      )}
      {shown === null || shown.reason === null ? null : (
        <p className="rail-reason" role="status" data-rail-reason={raised ?? 'none'}>
          {shown.reason}
        </p>
      )}
      </div>
      <PresetKpis />
      {/*
        Getting started, after OpenHands' sidebar checklist: three things a first session does, each
        ticked from the state this window already holds, never from a flag of its own. It folds away
        once all three are done.
      */}
      {steps.every((step) => step.done) || startDismissed ? null : (
        <details className="rail-start" data-rail-start={steps.filter((step) => step.done).length} data-rail-start-open={startOpen ? 'yes' : 'no'} open={startOpen} onToggle={(event) => setStartOpenPersisted(event.currentTarget.open)}>
          <summary className="rail-start-head" title={startOpen ? 'Hide the steps' : 'Four steps from a fresh install to a real result'}>
            <span className="rail-start-ring" aria-hidden="true" style={{ ['--done' as string]: String(steps.filter((step) => step.done).length / steps.length) }} />
            <span>Getting started</span>
            <span className="rail-start-count">
              {steps.filter((step) => step.done).length}/{steps.length}
            </span>

          </summary>
          <button
            type="button"
            className="rail-start-dismiss"
            data-rail-start-dismiss
            aria-label="Hide getting started"
            title="Hide getting started"
            onClick={(event) => {
              // A press on the close is not a press on the fold.
              event.preventDefault();
              event.stopPropagation();
              dismissStart();
            }}
          >
            <X size={12} strokeWidth={1.75} aria-hidden="true" />
          </button>
          <ul className="rail-start-list">
            {steps.map((step) => (
              <li key={step.id}>
                <button
                  type="button"
                  className="rail-start-item"
                  data-rail-start-item={step.id}
                  data-done={step.done ? 'yes' : 'no'}
                  aria-label={`${step.label}${step.done ? ', done' : ''}`}
                  onClick={step.act}
                >
                  <span className="rail-start-mark" aria-hidden="true">
                    {step.done ? <Check size={12} strokeWidth={2.25} /> : null}
                  </span>
                  {step.label}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="rail-foot">
        <AccountChip />
        <button
          type="button"
          className="rail-station"
          data-rail-settings
          aria-label="Settings"
          title="Settings"
          onClick={() => window.dispatchEvent(new CustomEvent('kepler:open-settings'))}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
            <circle cx="8" cy="8" r="2" />
            <path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4" strokeLinecap="round" />
          </svg>
          <span className="rail-label">Settings</span>
        </button>
      </div>
    </nav>
  );
}

/** The status a task row carries, as a word for the dot and for a screen reader. */
function statusOf(task: LoopTask, running: boolean): 'running' | 'done' | 'failed' | 'refused' | 'stopped' {
  if (running) return 'running';
  if (task.phase === 'failed') return task.detail?.startsWith('stopped') === true ? 'stopped' : 'failed';
  if (task.phase === 'refused') return 'refused';
  return 'done';
}

const STATUS_WORD = { running: 'Running', done: 'Done', failed: 'Failed', refused: 'Cannot be done', stopped: 'Stopped' } as const;

/**
 * One task in the sidebar, after the agent rows in Cursor's agents window and Devin's session list:
 * a status mark, the sentence fading out at the edge, the relative time, and Remove on hover.
 */
function TaskRow({ task, current, running, onOpen }: { task: LoopTask; current: boolean; running: boolean; onOpen: () => void }): JSX.Element {
  const status = statusOf(task, running);
  return (
    <div className="rail-task" data-rail-task={task.id} data-status={status} aria-current={current}>
      <button type="button" className="rail-task-open" onClick={onOpen} title={`${task.asked} · ${STATUS_WORD[status]}`}>
        <span className="rail-task-mark" data-status={status} data-unread={task.unread === true ? 'yes' : 'no'} aria-label={`${STATUS_WORD[status]}${task.unread === true ? ', new' : ''}`} />
        <span className="rail-task-title">{task.asked}</span>
        <span className="rail-task-time">{running ? '' : ago(task.at).replace(' ago', '')}</span>
      </button>
      {running ? null : (
        <button
          type="button"
          className="rail-task-remove"
          aria-label={`Remove ${task.asked}`}
          title="Remove"
          onClick={() => useLoopRun.getState().remove(task.id)}
        >
          <X size={12} strokeWidth={1.75} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
