import { useEffect, useRef, useState, type JSX } from 'react';
import { useKeplerStore } from '@renderer/state/store';
import { useWorkbench } from '@renderer/state/workbench';
import { useSelection } from '@renderer/state/selection';
import { listEmbodiments } from '../../../shared/embodiment/registry.ts';
import {
  contextFor,
  factText,
  saveContext,
  TARGET_LABELS,
  TARGET_TITLES,
  targetOf,
  type ContextFactId,
  type ContextFacts,
  type TargetAvailability,
} from '@renderer/design/context-facts';
import './context-bar.css';

/**
 * The five facts a person must never have to re-derive: project, embodiment, world, run pair and
 * target. Every fact is a picker, and each one persists per project, so reopening a folder restores
 * the robot and the world it was last looked at with rather than asking again.
 *
 * The last slot is always `Simulation only`. A bar that leaves safety implicit is the place a demo
 * becomes a hardware claim, and this one never becomes a hardware claim: the target is where a job
 * would run, and the pill beside it says what actually did.
 */
export function ContextBar(props: {
  readonly worlds?: readonly string[];
  readonly runPairs?: readonly string[];
  readonly targets?: TargetAvailability;
}): JSX.Element {
  const root = useWorkbench((state) => state.root);
  const station = useKeplerStore((state) => state.station);
  const dataset = useKeplerStore((state) => state.dataset);
  const { selected } = useSelection();

  const project = root === null ? null : (root.split('/').filter(Boolean).at(-1) ?? root);
  const targets = props.targets ?? { local: true, remote: false, hardware: false };

  const [facts, setFacts] = useState<ContextFacts>(() => contextFor(project, globalThis.localStorage));
  const [open, setOpen] = useState<ContextFactId | null>(null);
  const openRef = useRef<ContextFactId | null>(null);
  openRef.current = open;

  // Opening a different folder restores that folder's answers. A folder with none keeps the
  // embodiment it can infer (the build's own arm) and says `no world` until a world is chosen.
  useEffect(() => {
    setFacts(contextFor(project, globalThis.localStorage, { embodiment: listEmbodiments()[0]?.id ?? null }));
    setOpen(null);
  }, [project]);

  // One listener for the surface, dispatching through a ref: Escape lands on the render that is
  // current, not the one that registered it.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && openRef.current !== null) {
        event.preventDefault();
        setOpen(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const choose = (id: ContextFactId, value: string): void => {
    const next: ContextFacts = { ...facts, [id]: value } as ContextFacts;
    setFacts(next);
    saveContext(globalThis.localStorage, next);
    setOpen(null);
  };

  const options = (id: ContextFactId): readonly { readonly value: string; readonly label: string; readonly detail?: string | undefined; readonly disabled?: boolean | undefined }[] => {
    switch (id) {
      case 'project':
        return recentProjects().map((path) => ({ value: path, label: path.split('/').filter(Boolean).at(-1) ?? path, detail: path }));
      case 'embodiment':
        return listEmbodiments().map((embodiment) => ({ value: embodiment.id, label: embodiment.id, detail: `${embodiment.joints.length} joints` }));
      case 'world':
        return props.worlds === undefined || props.worlds.length === 0
          ? []
          : props.worlds.map((world) => ({ value: world, label: world }));
      case 'runPair':
        return props.runPairs === undefined || props.runPairs.length === 0
          ? []
          : props.runPairs.map((pair) => ({ value: pair, label: pair }));
      case 'target':
        return (['local', 'remote', 'hardware'] as const).map((target) => ({
          value: target,
          label: TARGET_LABELS[target],
          detail: targets[target] ? undefined : 'not attached',
          disabled: !targets[target],
        }));
    }
  };

  const empty: Readonly<Record<ContextFactId, string>> = {
    project: 'No folder has been opened from this window yet.',
    embodiment: 'This build knows one embodiment.',
    world: 'No scene file is in this project. Open a folder that holds one.',
    runPair: 'No two evaluations here are one seed range and its prefix.',
    target: 'No target is attached.',
  };

  /**
   * The fact's own attribute, so a test and a stylesheet can name a fact without knowing which
   * element carries it. It is kept beside the picker's attribute rather than instead of it.
   */
  const FACT_ATTR: Readonly<Record<ContextFactId, string>> = {
    project: 'data-context-project',
    embodiment: 'data-context-embodiment',
    world: 'data-context-world',
    runPair: 'data-context-run-pair',
    target: 'data-context-target',
  };

  const fact = (id: ContextFactId, text: string, title?: string): JSX.Element => {
    const rows = options(id);
    return (
      <span className="context-fact">
        <button
          type="button"
          className="context-item"
          {...{ [FACT_ATTR[id]]: '' }}
          data-context-picker={id}
          aria-haspopup="listbox"
          aria-expanded={open === id}
          title={title ?? `Change ${id === 'runPair' ? 'the run pair' : id}`}
          onClick={() => setOpen(open === id ? null : id)}
        >
          {text}
        </button>
        {open === id ? (
          <div className="context-menu" role="listbox" aria-label={`Choose ${id === 'runPair' ? 'run pair' : id}`} data-context-menu={id}>
            {rows.length === 0 ? (
              <p className="context-empty" data-context-empty={id}>{empty[id]}</p>
            ) : (
              rows.map((row) => (
                <button
                  key={row.value}
                  type="button"
                  role="option"
                  aria-selected={false}
                  aria-disabled={row.disabled ? true : undefined}
                  disabled={row.disabled}
                  className="context-option"
                  data-context-option={row.value}
                  onClick={() => {
                    if (row.disabled) return;
                    if (id === 'project') {
                      // The folder is the window's to open, not the bar's: the bar asks, and the
                      // shell's own open path is what reads it.
                      window.dispatchEvent(new CustomEvent('kepler:open-project', { detail: { root: row.value } }));
                      setOpen(null);
                      return;
                    }
                    choose(id, row.value);
                  }}
                >
                  <span>{row.label}</span>
                  {row.detail === undefined ? null : <span className="context-option-detail">{row.detail}</span>}
                </button>
              ))
            )}
          </div>
        ) : null}
      </span>
    );
  };

  const target = targetOf(targets);
  const shown: ContextFacts = { ...facts, project, target };

  return (
    <div className="context-bar" data-context-bar>
      {fact('project', factText('project', shown), root ?? 'No folder is open')}
      {fact('embodiment', factText('embodiment', shown))}
      {fact('world', factText('world', shown))}
      {fact('runPair', factText('runPair', shown))}
      <span className="context-item" data-context-station title="the station the canvas is showing">{station}</span>
      <span className="context-item" data-context-iteration title="the iteration every station is a view of">{selected === null ? 'no iteration' : selected.id}</span>
      <span className="context-item" data-context-dataset title="the dataset the folder holds">{dataset.status === 'idle' ? 'no dataset' : `dataset ${dataset.status}`}</span>
      {fact('target', `${TARGET_LABELS[target]} · MuJoCo 3.4.0`, TARGET_TITLES[target])}
      <span className="context-sim" data-context-safety title="no command reaches hardware in this beta">Simulation only</span>
    </div>
  );
}

/** The folders this window has opened, newest first. A person's own recents, on this machine. */
function recentProjects(): readonly string[] {
  try {
    const raw = globalThis.localStorage.getItem('kepler:recent-projects');
    const parsed: unknown = raw === null ? [] : JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === 'string').slice(0, 6) : [];
  } catch {
    return [];
  }
}
