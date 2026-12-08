import { toggleSidebar, useSidebarHidden } from '@renderer/state/sidebar';
import { STATIONS, shellChrome } from '@renderer/design/shell';
import { folderName, useWorkbench } from '@renderer/state/workbench';
import { useWorkspaceDiagnostics } from '@renderer/state/workspace-diagnostics';
import { listEmbodiments } from '../../shared/embodiment/registry.ts';
import { useLoopRun } from '@renderer/state/loop-run';
import { goBack, goForward } from '@renderer/state/history';
import { fillComposer, focusAsk } from '@renderer/state/loop-actions';
import { STATION_IDS, stationById } from '@renderer/design/shell';
import { useAgentKeys } from '@renderer/state/agent-keys';
import { useCallback, useEffect, useMemo, useState, type JSX } from 'react';
import { Inspector } from './components/Inspector';
import { CorpusDrawer } from './components/CorpusDrawer';
import { ReviewPanel } from './components/ReviewPanel';
import { DataDiffDrawer } from './components/DataDiffDrawer';
import { RegistryDrawer } from './components/RegistryDrawer';
import { LadderDrawer } from './components/LadderDrawer';
import { IntakeDrawer } from './components/IntakeDrawer';
import { SweepPanel } from './components/SweepPanel';
import { IterationStrip } from './components/IterationStrip';
import { ContextBar } from './components/ContextBar';
import { BottomDock } from './components/BottomDock';
import { PanelBoundary } from './components/PanelBoundary';
import { Rail } from './components/Rail';
import { StationSurface } from './components/StationSurface';
import { ActionSurface } from './stations/actions/ActionSurface';
import { ACTION_ENTRIES } from './stations/actions/action-fixtures';
import { entryFromPreview, type ActionEntry } from './stations/actions/actions';
import { openRoot } from './state/store';
import { openFolderFlow } from './state/open-folder';
import { pinParams } from './state/pin-params';
import { useKeplerStore } from './state/store';
import type { FactId } from '../../shared/loop';
import type { ActionRunContext } from '../../shared/bridge';
import { useDemoChannel } from './state/beats';
import { useKeymap } from './state/keys';
import { useAdoption } from './state/adoption';
import { FirstLaunch } from './stations/adopt/FirstLaunch';
import { TermsGate, useTermsAccepted } from './components/TermsGate';
import { BUG_REPORT_URL, FEEDBACK_URL } from '../../shared/feedback-links';
import { Onboarding, type ReadinessRow, type StackChoice } from './components/Onboarding';
import { CredentialsPanel } from './components/CredentialsPanel';
import { ConsentPanel } from './components/ConsentPanel';
import { CrashNotice } from './components/CrashNotice';
import { SafeModeNotice } from './components/SafeModeNotice';
import { CommandPalette, OPEN_PALETTE_EVENT } from './components/CommandPalette';
import { AccountSheet } from './components/AccountSettings';
import { useAccount } from './state/account';
import { SpotlightTour, startTour, TOUR_KEY } from './components/SpotlightTour';
import { RightDock } from './components/RightDock';
import { paletteIndex, PALETTE_KIND_STATIONS } from './design/palette';
import { paletteKeyFor } from './design/shortcuts';
import { applyWorkspacePreset, restoreWorkspacePreset } from './design/workspace-presets';
import { syncStationOrder } from './state/station-order';
import { WORKSPACE_PRESETS } from '../../shared/workspace-presets.ts';
import { useAppearance, writeSettingValue } from './state/appearance';
import { installSpotlight } from './design/spotlight';
import { installGlide } from './design/glide';
import './design/motion.css';
import './design/type.css';
import './design/antigravity.css';
import './design/cursor.css';
import { installHint } from './design/hint';

/**
 * What each action invalidates, read from the registry when the surface loads it. Kept
 * beside the entries rather than on them because the surface's entry type is the station's
 * to shape; the shell owns the write side and the loop it triggers.
 */
const INVALIDATES = new Map<string, readonly FactId[]>();

/**
 * The one parameter the shell supplies and main cannot: the episode a person is looking at.
 * Everything else about an exclusion — which set, which reason, who — main resolves from the
 * folder, because a reason the surface invented would be a decision with no author.
 */
function contextFor(id: string, root: string): ActionRunContext {
  if (id === 'exclude-episode') {
    const episode = useKeplerStore.getState().selection?.episodeIndex;
    return episode === undefined ? { root } : { root, params: { episode } };
  }
  if (id === 'pin-episodes') {
    // The episodes the table is showing, in the order it shows them: a pin names what a person
    // chose to look at, and two different views of one folder are the two sets a data diff exists
    // to compare. An empty table pins nothing, which the action refuses with a sentence.
    return { root, params: { episodes: pinParams(useKeplerStore.getState().dataset) } };
  }
  return { root };
}

/**
 * The registry, as the surface needs it: every action the product holds, each with the
 * preview it would print. An action the registry cannot preview is still listed, and
 * the surface's own filter is what keeps it out.
 */
async function loadActions(): Promise<ActionEntry[]> {
  const bridge = window.kepler;
  const root = openRoot(useKeplerStore.getState());
  if (bridge?.actions === undefined || bridge.preview === undefined || root === null) {
    return [...ACTION_ENTRIES];
  }
  const registry = await bridge.actions();
  for (const entry of registry) INVALIDATES.set(entry.id, entry.invalidates);
  const previews = await Promise.all(
    registry.map((entry) => bridge.preview(entry.id, contextFor(entry.id, root)).catch(() => null)),
  );
  return previews
    .filter((preview): preview is NonNullable<typeof preview> => preview !== null)
    .map((preview) => entryFromPreview(preview));
}

/**
 * Runs a confirmed action, then recomputes everything that action declared it invalidates,
 * so the receipt reports the change and the values that followed from it in one line. The
 * loop is the reason a person can act twice; a receipt that leaves the number stale is the
 * same lie as a preview that describes an action instead of being one.
 */
async function runAction(entry: ActionEntry) {
  const bridge = window.kepler;
  const root = openRoot(useKeplerStore.getState());
  if (bridge?.perform === undefined || root === null) {
    return;
  }
  const receipt = await bridge.perform(entry.id as never, contextFor(entry.id, root));
  const facts = INVALIDATES.get(entry.id) ?? [];
  if (!receipt.ok || facts.length === 0 || bridge.recompute === undefined) {
    return receipt;
  }
  const sentences: string[] = [];
  for (const changed of facts) {
    const loop = await bridge.recompute({ root, changed });
    for (const value of loop.recomputed) {
      if (value.sentence.length > 0 && !receipt.summary.includes(value.sentence)) sentences.push(value.sentence);
    }
  }
  return sentences.length === 0 ? receipt : { ...receipt, summary: `${receipt.summary} · ${sentences.join(' · ')}` };
}

/** Refreshes everything the changed facts made stale, in dependency order. */
async function recomputeLoop(facts: readonly FactId[]) {
  const bridge = window.kepler;
  const root = openRoot(useKeplerStore.getState());
  if (bridge?.recompute === undefined || root === null) {
    return [];
  }
  const results = [];
  for (const changed of facts) {
    results.push(await bridge.recompute({ root, changed }));
  }
  return results;
}

/** The stack answer this window wrote down, when the wizard is reopened. */
function storedStack(): StackChoice | undefined {
  try {
    const value = localStorage.getItem('kepler.wizard.stack');
    return value === 'lerobot' || value === 'ros2' || value === 'isaac' || value === 'other' ? value : undefined;
  } catch {
    return undefined;
  }
}

const LOCAL_READY: ReadinessRow = {
  id: 'local',
  label: 'This Mac',
  state: 'ready',
  sentence: 'Kepler is running here; a local run uses this machine.',
};

export function App(): JSX.Element {
  useDemoChannel();
  useKeymap();
  // Readiness is read from what is configured, never from what the feature could do. Until both
  // status calls answer, only this machine is shown: an unasked question is not a "no".
  const [readiness, setReadiness] = useState<readonly ReadinessRow[]>([LOCAL_READY]);
  /** Incremented when the wizard opens, so a credential added in Settings is read again. */
  const [readinessTick, setReadinessTick] = useState(0);
  useEffect(() => {
    setReadiness([LOCAL_READY]);
    const bridge = window.kepler;
    if (bridge === undefined) return;
    let cancelled = false;
    void Promise.allSettled([bridge.credentialStatus(), bridge.hubTokenStatus()]).then(([credential, token]) => {
      if (cancelled) return;
      const rows: ReadinessRow[] = [LOCAL_READY];
      if (credential.status === 'fulfilled') {
        rows.push(
          credential.value.present
            ? {
                id: 'kaggle',
                label: 'Kaggle T4',
                state: 'ready',
                sentence: `A Kaggle credential${credential.value.username === null ? '' : ` for ${credential.value.username}`} is saved; a GPU test can be submitted.`,
              }
            : { id: 'kaggle', label: 'Kaggle T4', state: 'not-configured', sentence: 'Add a Kaggle credential in Settings before a GPU test can be submitted.' },
        );
      } else {
        rows.push({ id: 'kaggle', label: 'Kaggle T4', state: 'unverified', sentence: 'Kepler could not read the saved Kaggle credential; open Settings to check it.' });
      }
      if (token.status === 'fulfilled') {
        rows.push(
          token.value.present
            ? { id: 'hugging-face', label: 'Hugging Face', state: 'ready', sentence: 'A Hugging Face token is saved; a gated dataset can download.' }
            : { id: 'hugging-face', label: 'Hugging Face', state: 'not-configured', sentence: 'No token is saved. Public models need none; a gated one asks for this first.' },
        );
      } else {
        rows.push({ id: 'hugging-face', label: 'Hugging Face', state: 'unverified', sentence: 'Kepler could not read the saved Hugging Face token; open Settings to check it.' });
      }
      let host = '';
      try {
        host = localStorage.getItem('kepler:ssh-host')?.trim() ?? '';
      } catch {
        // A refused store means no host is recorded here.
      }
      rows.push(
        host === ''
          ? { id: 'ssh', label: 'SSH', state: 'not-configured', sentence: 'A lab GPU is reached through the keys in ~/.ssh; no host is configured here yet.' }
          : { id: 'ssh', label: 'SSH', state: 'unverified', sentence: `${host} is saved; Kepler has not connected to it, so its keys and GPU are not verified.` },
      );
      setReadiness(rows);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  // The appearance settings, written onto the document: the density and type the tokens name, and
  // the 30 fps resource mode, which is one attribute the emitted stylesheet and the paint gate read.
  useAppearance();
  // The cursor spotlight on cards, after Magic UI's Magic Card: one listener for the window.
  useEffect(() => installSpotlight(), []);
  // A chosen workspace survives the window: its density and accent are restored, while the page a
  // person left stays theirs rather than jumping to the preset's first page on every launch.
  useEffect(() => {
    restoreWorkspacePreset();
    syncStationOrder();
  }, [readinessTick]);
  // The selection glides between tabs and segmented choices (Linear, Vercel, Cursor's mode switch).
  useEffect(() => installGlide(), []);
  // One hover label for every `title` and icon-only control, after T3 Code's tooltip.
  useEffect(() => installHint(), []);
  // The first launch reads the machine before it shows the brief. A person sees what was
  // found, can remove any line and the inference with it, and only then the product opens.
  /**
   * The credential and update panels open from the application menu and from the rail's settings
   * control, which is the one place a person looks for a setting that has nothing to do with the
   * folder they have open. Both menu items lead to this one sheet, and each listener only flips a
   * flag, so nothing it captured can go stale.
   */
  const [credentials, setCredentials] = useState(false);
  /** The settings page asked for, so a link to Models or Profile opens on that page. */
  const [settingsSection, setSettingsSection] = useState<string | null>(null);
  useEffect(() => {
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (bridge?.onOpenCredentials === undefined) return;
    return bridge.onOpenCredentials(() => setCredentials(true));
  }, []);
  useEffect(() => {
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (bridge?.onOpenUpdates === undefined) return;
    return bridge.onOpenUpdates(() => setCredentials(true));
  }, []);
  useEffect(() => {
    const open = (event: Event): void => {
      const section = (event as CustomEvent<{ section?: string } | null>).detail?.section;
      setSettingsSection(section ?? null);
      setCredentials(true);
    };
    window.addEventListener('kepler:open-settings', open);
    return () => window.removeEventListener('kepler:open-settings', open);
  }, []);
  /**
   * What this boot is running without. The decision was made before the app was ready — the GPU
   * process has to be off before it starts — so the window asks instead of recomputing it.
   */
  const [safeModeSentence, setSafeModeSentence] = useState('');
  useEffect(() => {
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (typeof bridge?.safeMode !== 'function') return;
    void bridge.safeMode().then((status) => setSafeModeSentence(status.on ? status.sentence : '')).catch(() => undefined);
  }, []);
  /**
   * What this window is owed about a renderer it lost — this run's, or the last one's. Asked on
   * mount rather than pushed, because the page that has to show it is the reload that followed the
   * death: a pushed message would land in the renderer that died.
   */
  const [crashNotice, setCrashNotice] = useState<{ readonly sentence: string; readonly report: string | null }>({ sentence: '', report: null });
  useEffect(() => {
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (typeof bridge?.crashNotice !== 'function') return;
    void bridge
      .crashNotice()
      .then((notice) => setCrashNotice({ sentence: notice.sentence, report: notice.report }))
      .catch(() => undefined);
  }, []);
  const adoption = useAdoption();
  const [termsOk, acceptTerms] = useTermsAccepted();
  const adopting = adoption.phase === 'reading' || adoption.phase === 'found' || adoption.phase === 'empty';
  /**
   * The inspector is context for a dataset or an episode. With neither, it is 320 pixels of the
   * word "not measured" beside a surface that could use the room, so it is not rendered at all.
   */
  const inspectorHasContent = useKeplerStore((state) => state.dataset.status !== 'idle' || state.selection !== null);
  /**
   * K31 (M6): the Inspector is closed until asked for, as Antigravity's right panel; the panel button
   * in the top bar opens it and the choice outlives the window.
   */
  const [inspectorOpen, setInspectorOpen] = useState(() => {
    try {
      return globalThis.localStorage.getItem('kepler:inspector-open') === 'yes';
    } catch {
      return false;
    }
  });
  const toggleInspector = (): void => {
    setInspectorOpen((open) => {
      try {
        globalThis.localStorage.setItem('kepler:inspector-open', open ? 'no' : 'yes');
      } catch {
        // A refused store keeps the choice for this window only.
      }
      return !open;
    });
  };
  const inspectorLive = inspectorHasContent && inspectorOpen;
  const currentStation = useKeplerStore((state) => state.station);
  const jobRunning = useLoopRun((state) => state.runningId !== null);
  /** The pages that use the robot, scene and run pickers keep the full bar; the rest are project / page. */
  const projectRoot = useWorkbench((state) => state.root);
  const runsRead = useKeplerStore((state) => state.fossils.status === 'ready');
  const chrome = shellChrome({ station: currentStation, project: projectRoot, runsRead, jobRunning });
  const fullBar = chrome.fullBar;
  /** The bottom bar is for jobs and logs: shown where those happen, or while something runs. */
  const showDock = chrome.dock;
  const agentOpen = useKeplerStore((state) => state.operationOpen);
  /**
   * The palette, on the keystroke people already use for one.
   *
   * Its rows are the things this product holds. Runs come from the verdicts the store has recorded,
   * because that is the list that is already in the renderer; files, datasets and embodiments need
   * their own store slices and until they have them the palette shows the runs it does have rather
   * than dressing an empty index up as a feature.
   */
  const [paletteOpen, setPaletteOpen] = useState(false);
  /** The setup wizard, reopened from the palette; it is a layer because a folder can be behind it. */
  const [wizardOpen, setWizardOpen] = useState(false);
  /**
   * M6: the bundled sample is the fifteen-second way in, wherever a first session can find it (the
   * adoption screen and the setup wizard). It opens the same reader a folder does and lands on Data
   * where its quality flags are already ranked; no download, account or GPU. A build without the
   * bundled folder keeps the screen it was on rather than pretending it opened something.
   */
  const openSample = (): void => {
    void (async () => {
      const bridge = typeof window === 'undefined' ? undefined : window.kepler;
      if (typeof bridge?.sampleDataset !== 'function') return;
      try {
        const sample = await bridge.sampleDataset();
        setWizardOpen(false);
        adoption.dismiss();
        useKeplerStore.getState().setStation('data');
        await useKeplerStore.getState().openDataset(sample.path);
      } catch {
        // The store's own error state names what the reader could not open.
      }
    })();
  };
  /**
   * Skills and MCP tools are asked for when the palette opens, not when the window mounts: listing
   * MCP tools starts each enabled server, and opening the application must not spawn processes a
   * person did not ask for. A failure leaves the other rows working and adds none from that source.
   */
  const [paletteSkills, setPaletteSkills] = useState<readonly { readonly id: string; readonly title: string }[]>([]);
  const [paletteMcp, setPaletteMcp] = useState<readonly { readonly id: string; readonly title: string; readonly serverName: string }[]>([]);
  const verdicts = useKeplerStore((state) => state.verdicts);
  const paletteTasks = useLoopRun((state) => state.tasks);
  const tree = useWorkbench((state) => state.tree);
  const diagnostics = useWorkspaceDiagnostics((state) => state.diagnostics);
  const datasetRoot = useKeplerStore((state) => (state.dataset.status === 'ready' ? state.dataset.index.root : null));
  /**
   * The palette is the command centre, as Cursor's and Antigravity's are: every page, every action
   * this window can take, and every task asked, before any folder is open. Runs join when they exist.
   */
  const paletteActions = useMemo(() => {
    const go = STATION_IDS.map((id) => ({ id: `go:${id}`, label: `Go to ${stationById(id).title}`, detail: 'Page', run: () => useKeplerStore.getState().setStation(id) }));
    const acts = [
      { id: 'new-task', label: 'New task', detail: '⌘N', run: () => { useLoopRun.getState().newTask(); useKeplerStore.getState().setStation('loop'); } },
      { id: 'open-folder', label: 'Open folder', detail: '⌘O', run: () => void openFolderFlow() },
      { id: 'settings', label: 'Open settings', detail: 'Settings', run: () => window.dispatchEvent(new CustomEvent('kepler:open-settings')) },
      { id: 'wizard', label: 'Run setup again', detail: 'Wizard', run: () => { setReadinessTick((tick) => tick + 1); setWizardOpen(true); } },
      { id: 'send-feedback', label: 'Send feedback', detail: 'Opens kyroslabs.tech in your browser', run: () => { window.open(FEEDBACK_URL, '_blank', 'noreferrer'); } },
      { id: 'report-bug', label: 'Report a bug', detail: 'Opens a GitHub issue in your browser', run: () => { window.open(BUG_REPORT_URL, '_blank', 'noreferrer'); } },
      { id: 'report', label: 'Report a problem…', detail: 'Saves a report to attach to an email', run: () => window.dispatchEvent(new CustomEvent('kepler:open-settings', { detail: { section: 'settings-about' } })) },
      { id: 'shortcuts', label: 'Keyboard shortcuts', detail: '?', run: () => window.dispatchEvent(new CustomEvent('kepler:open-settings', { detail: { section: 'settings-shortcuts' } })) },
      { id: 'sidebar', label: 'Show or hide the sidebar', detail: '⌘B', run: () => toggleSidebar() },
      { id: 'agent', label: 'Ask the agent', detail: '⌘J', run: () => focusAsk() },
      { id: 'tour', label: 'Replay the tour', detail: 'Help', run: () => startTour() },
      { id: 'sign-in', label: 'Sign in to Kepler', detail: 'Account', run: () => useAccount.getState().openSheet() },
      { id: 'back', label: 'Back', detail: '⌘[', run: () => goBack() },
      { id: 'forward', label: 'Forward', detail: '⌘]', run: () => goForward() },
    ];
    const tasks = paletteTasks.slice(0, 20).map((task) => ({
      id: `task:${task.id}`,
      label: task.asked,
      detail: 'Task',
      run: () => { useLoopRun.getState().open(task.id); useKeplerStore.getState().setStation('loop'); },
    }));
    const skills = paletteSkills.map((skill) => ({
      id: `skill:${skill.id}`,
      label: skill.title,
      detail: 'Built-in skill',
      run: () => {
        fillComposer(`/${skill.id} `);
        useKeplerStore.getState().setStation('loop');
      },
    }));
    const mcp = paletteMcp.map((tool) => ({
      id: `mcp:${tool.id}`,
      label: tool.title,
      detail: `MCP · ${tool.serverName}`,
      run: () => window.dispatchEvent(new CustomEvent('kepler:open-settings', { detail: { section: 'settings-mcp' } })),
    }));
    const presets = WORKSPACE_PRESETS.map((preset) => ({
      id: `preset:${preset.id}`,
      label: `Workspace: ${preset.title}`,
      detail: preset.sentence,
      run: () => {
        applyWorkspacePreset(preset);
        syncStationOrder();
        const first = preset.stations[0];
        if (first !== undefined) useKeplerStore.getState().setStation(first);
      },
    }));
    return [...acts, ...presets, ...skills, ...mcp, ...tasks, ...go];
  }, [paletteTasks, paletteSkills, paletteMcp]);
  const paletteItems = useMemo(
    () =>
      paletteIndex({
        files: tree === null ? [] : tree.files.filter((file) => file.kind === 'file').map((file) => file.path),
        runs: verdicts.map((verdict) => ({ id: verdict.id, detail: String(verdict.reason) })),
        datasets: datasetRoot === null ? [] : [{ id: folderName(datasetRoot), detail: datasetRoot }],
        embodiments: listEmbodiments().map((embodiment) => ({
          id: embodiment.id,
          detail: `${String(embodiment.joints.length)} joints`,
        })),
        signals: diagnostics.map((finding) => ({ id: finding.code, detail: finding.severity })),
        actions: paletteActions.map(({ id, label, detail }) => ({ id, label, detail })),
      }),
    [tree, verdicts, datasetRoot, diagnostics, paletteActions],
  );
  const chooseFromPalette = useCallback(
    (item: { readonly kind: keyof typeof PALETTE_KIND_STATIONS; readonly id?: string }) => {
      setPaletteOpen(false);
      const action = item.kind === 'action' ? paletteActions.find((one) => one.id === item.id) : undefined;
      if (action !== undefined) {
        action.run();
        return;
      }
      // A file result is a file, not a page: opening it is the move a person would make by hand,
      // and landing on Code with the tab already open is what the row promised.
      if (item.kind === 'file' && item.id !== undefined) {
        void useWorkbench.getState().openFile(item.id);
        useKeplerStore.getState().setStation('code');
        return;
      }
      useKeplerStore.getState().setStation(PALETTE_KIND_STATIONS[item.kind]);
    },
    [paletteActions],
  );
  useEffect(() => {
    if (!paletteOpen) return undefined;
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (bridge?.skillsList !== undefined) {
      void bridge
        .skillsList(projectRoot === null ? {} : { root: projectRoot })
        .then((list) => setPaletteSkills(list.skills.filter((skill) => skill.source === 'builtin').map((skill) => ({ id: skill.id, title: skill.title }))))
        .catch(() => setPaletteSkills([]));
    }
    if (bridge?.mcpTools !== undefined) {
      void bridge
        .mcpTools()
        .then((answer) => {
          const tools = 'tools' in answer ? answer.tools : answer.ok ? answer.value : [];
          return setPaletteMcp(tools.map((tool) => ({ id: tool.id, title: tool.title ?? tool.name, serverName: tool.serverName })));
        })
        .catch(() => setPaletteMcp([]));
    }
    return undefined;
  }, [paletteOpen, projectRoot]);
  /**
   * One owner for the command keys, in the capture phase so the old ⌘K handler in the action surface
   * never sees the keystroke: ⌘K opens the palette, ⌘⇧K the action surface, and ⌘⇧P stays the palette.
   * The action surface listens on the bubble phase for ⌘K, so opening it means sending it the key it
   * already knows rather than adding a second way into the same component.
   */
  useEffect(() => {
    let forwarding = false;
    const openActions = (): void => {
      forwarding = true;
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true }));
      forwarding = false;
    };
    const onKey = (event: KeyboardEvent): void => {
      if (forwarding) return;
      const meaning = paletteKeyFor(event);
      if (meaning === null) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (meaning === 'actions') openActions();
      else setPaletteOpen((open) => !open);
    };
    window.addEventListener('keydown', onKey, { capture: true });
    const onOpen = (): void => setPaletteOpen(true);
    window.addEventListener(OPEN_PALETTE_EVENT, onOpen);
    return () => {
      window.removeEventListener('keydown', onKey, { capture: true });
      window.removeEventListener(OPEN_PALETTE_EVENT, onOpen);
    };
  }, []);
  // ⌘B shows and hides the sidebar, as in Cursor and VS Code. Caught before the station keys so the
  // bare B (bisect) is untouched and the accelerator never reaches it.
  const sidebarHidden = useSidebarHidden();
  useAgentKeys();
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'b') {
        event.preventDefault();
        event.stopImmediatePropagation();
        toggleSidebar();
      }
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
  }, []);

  // The first launch is the whole window; a docked agent behind it is a mode nobody can see.
  useEffect(() => {
    if (!wizardOpen) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setWizardOpen(false);
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
  }, [wizardOpen]);

  useEffect(() => {
    if (adopting && useKeplerStore.getState().operationOpen) {
      useKeplerStore.getState().setOperationOpen(false);
    }
  }, [adopting]);

  return (
    <div className={`shell${inspectorLive ? '' : ' shell-focus'}${agentOpen ? ' shell-agent' : ''}${sidebarHidden ? ' shell-railless' : ''}`}>
      {sidebarHidden ? null : <Rail />}
      <div className="column">
        {/* One bar: where you are, then the commands. The context reads as a breadcrumb inside it. */}
        <IterationStrip
          minimal={!fullBar}
          context={<ContextBar page={fullBar ? null : (STATIONS.find((entry) => entry.id === currentStation)?.title ?? null)} />}
          right={
            inspectorHasContent ? (
              <button
                type="button"
                className="strip-panel-toggle"
                data-inspector-toggle={inspectorOpen ? 'open' : 'closed'}
                aria-pressed={inspectorOpen}
                aria-label={inspectorOpen ? 'Close the Inspector' : 'Open the Inspector'}
                title={inspectorOpen ? 'Close the Inspector' : 'Open the Inspector: the selection, its position, length and cameras'}
                onClick={toggleInspector}
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.25" aria-hidden="true">
                  <rect x="1.5" y="2.5" width="13" height="11" rx="2" />
                  <path d="M10 2.5v11" />
                </svg>
              </button>
            ) : null
          }
        />
        <PanelBoundary name="Station">
          <StationSurface />
        </PanelBoundary>
        {showDock ? <BottomDock /> : null}
      </div>
      {/*
        The inspector and the agent share the right-hand column. The agent is not a layer over the
        canvas and not a drawer a person summons: on a machine with no key it is where the sentence
        saying what to add is printed, and a message behind a keystroke is a mode by another name.
      */}
      {inspectorLive ? (
        <div className="column-right">
          <RightDock tabs={['Inspector']} inspector={<Inspector />} agent={null} />
        </div>
      ) : null}
      <SafeModeNotice sentence={safeModeSentence} />
      <CrashNotice sentence={crashNotice.sentence} report={crashNotice.report} />
      <CommandPalette open={paletteOpen} items={paletteItems} onChoose={chooseFromPalette} onClose={() => setPaletteOpen(false)} />
      {wizardOpen ? (
        <div className="wizard-layer" role="dialog" aria-modal="true" aria-label="Setup">
          <Onboarding
            capabilities={diagnostics.map((finding) => ({
              label: finding.code,
              state: 'measured' as const,
              sentence: finding.message,
            }))}
            readiness={readiness}
            stack={storedStack() ?? 'lerobot'}
            onStack={(stack: StackChoice) => {
              try {
                localStorage.setItem('kepler.wizard.stack', stack);
              } catch {
                // A refused store keeps the answer for this window only.
              }
            }}
            onTheme={(theme) => writeSettingValue('appearance.theme', theme)}
            onOpenFolder={() => {
              // Keep the wizard on its readiness step: opening the picker is the answer to step one,
              // not the end of the setup. The native dialog sits above this layer.
              void openFolderFlow();
            }}
            onOpenSample={openSample}
            onDone={() => setWizardOpen(false)}
          />
        </div>
      ) : null}
      {adopting ? (
        <div className="shell-adopt">
          <FirstLaunch
            report={adoption.report}
            progress={adoption.progress}
            onDone={() => {
              finishOnboarding();
              adoption.dismiss();
            }}
            onOpenFolder={() => {
              finishOnboarding();
              adoption.dismiss();
              void openFolderFlow({ land: 'loop' });
            }}
            onOpenSample={openSample}
            onOpenDataset={(folder) => {
              // Opening what the scan found is the first useful screen, so it lands on the station
              // that shows the episodes: the same reader the picker uses, on a folder the product
              // has already proved it can read, and then the table over it rather than the Code
              // station a first launch happens to open on.
              finishOnboarding();
              adoption.dismiss();
              const store = useKeplerStore.getState();
              store.setStation('data');
              void store.openDataset(folder);
            }}
          />
        </div>
      ) : null}
      {/* The corpus sits over every station: it is a question about all of them at once. */}
      <CorpusDrawer />
      {/* The review queue is the other question about all of them: what is waiting for a person. */}
      <ReviewPanel />
      {/* And the third: what changed between two pinned reference sets, by content hash. */}
      <DataDiffDrawer />
      {/* And the fourth: a definition a person edits, the spend it states, and its runs' own rows. */}
      <SweepPanel />
      {/* The one setting this product has: the Kaggle credential a submitted fit runs on. */}
      {credentials ? <CredentialsPanel section={settingsSection} onClose={() => { setCredentials(false); setSettingsSection(null); }} /> : null}
      <AccountSheet />
      {adopting || !termsOk ? null : <SpotlightTour />}
      {termsOk ? null : <TermsGate onAccept={acceptTerms} />}
      {/* And the registry: the policies this profile admitted, and the way in for another bundle. */}
      <RegistryDrawer />
      {/* And the ladder: a versioned task suite, the claims over it, and the gate a tag has to pass. */}
      <LadderDrawer />
      {/* And the intake: a foreign folder, what it turned out to be, and the takes it became. */}
      <IntakeDrawer />
      {/* And the operation surface: its calls, the gate's verdict on each answer, and the stop. */}
      {/* And what may leave the machine at all: the bytes, the grant, and the withdrawal. */}
      <ConsentPanel />
      <ActionSurface
        entries={ACTION_ENTRIES}
        loadEntries={loadActions}
        onRun={runAction}
        recompute={recomputeLoop}
      />
    </div>
  );
}
/** The end of the first launch: Home in front, and the tour asked for once. */
function finishOnboarding(): void {
  useKeplerStore.getState().setStation('loop');
  try {
    if (globalThis.localStorage.getItem(TOUR_KEY) !== 'done') globalThis.localStorage.setItem(TOUR_KEY, 'start');
  } catch {
    // A refused store simply skips the tour.
  }
}
