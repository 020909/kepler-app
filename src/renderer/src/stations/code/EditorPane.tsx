import { KeplerMark } from '@renderer/components/KeplerMark';
import { useEffect, useRef, useState, type JSX } from 'react';
import type * as MonacoApi from 'monaco-editor';
import { isLaunchFile, launchMarkers } from './launch-diagnostics.ts';
import { workspaceMarkers } from './workspace-markers.ts';
import { useWorkbench } from '@renderer/state/workbench';
import { useWorkspaceDiagnostics } from '@renderer/state/workspace-diagnostics';

/** What the editor needs from the Monaco module, loaded the first time a file is opened. */
type EditorModule = typeof import('@renderer/editor/monaco');

/** Where a `_target_` on this line resolves to, if it does. */
function definitionFor(line: number): { file: string; line: number } | null {
  const state = useWorkbench.getState();
  if (state.composed === null || state.active === null) return null;
  for (const target of state.composed.targets) {
    if (target.file === null || target.line === null) continue;
    const entry = state.composed.entries.find((candidate) => candidate.path === target.path);
    if (entry?.sourceFile === state.active && entry.sourceLine === line) {
      return { file: target.file, line: target.line };
    }
  }
  return null;
}

/** Opens a file and puts the cursor on a line, which is what a definition is. */
function openAt(file: string, line: number): void {
  void useWorkbench
    .getState()
    .openFile(file)
    .then(() => useWorkbench.getState().revealAt(file, line));
}

/**
 * The editor, one Monaco model per open tab.
 *
 * Monaco is imported when the workbench first shows a file, not when the shell mounts:
 * it is a large dependency, and an application that starts on a brief should not parse an
 * editor to do it. A model survives a tab switch, so undo and the cursor belong to the file
 * rather than to the panel. The buffer is written back to the store on every keystroke
 * because the bindings panel composes the text on screen — a panel that described the saved
 * file while the person typed would be describing a different document.
 */
export function EditorPane(): JSX.Element {
  const host = useRef<HTMLDivElement | null>(null);
  const library = useRef<EditorModule | null>(null);
  const editor = useRef<MonacoApi.editor.IStandaloneCodeEditor | null>(null);
  const models = useRef(new Map<string, MonacoApi.editor.ITextModel>());
  const [loaded, setLoaded] = useState(0);
  const active = useWorkbench((state) => state.active);
  const tab = useWorkbench((state) => state.tabs.find((candidate) => candidate.path === state.active) ?? null);
  const reveal = useWorkbench((state) => state.reveal);
  const composed = useWorkbench((state) => state.composed);
  const workspaceDiagnostics = useWorkspaceDiagnostics((state) => state.diagnostics);

  useEffect(() => {
    const container = host.current;
    if (container === null) return;
    let cancelled = false;
    let instance: MonacoApi.editor.IStandaloneCodeEditor | null = null;

    void import('@renderer/editor/monaco').then((module) => {
      if (cancelled || host.current === null) return;
      library.current = module;
      // The editor follows the shell's theme; a module without the helper (a test double) gets dark.
      let theme = 'kepler';
      try {
        theme = module.editorTheme();
      } catch {
        theme = 'kepler';
      }
      instance = module.monaco.editor.create(host.current, {
        value: '',
        theme,
        fontSize: module.EDITOR_FONT_SIZE,
        fontFamily: module.EDITOR_FONT_FAMILY,
        fontLigatures: true,
        lineNumbersMinChars: 3,
        minimap: { enabled: false },
        scrollBeyondLastLine: false,
        renderLineHighlight: 'line',
        automaticLayout: true,
        padding: { top: 8, bottom: 8 },
        tabSize: 2,
        smoothScrolling: false,
        contextmenu: true,
        wordWrap: 'off',
      });
      editor.current = instance;

      instance.onDidChangeModelContent(() => {
        const model = instance?.getModel() ?? null;
        const path = useWorkbench.getState().active;
        if (model === null || path === null) return;
        useWorkbench.getState().edit(path, model.getValue());
      });

      instance.addAction({
        id: 'kepler.save',
        label: 'Save the file',
        keybindings: [module.monaco.KeyMod.CtrlCmd | module.monaco.KeyCode.KeyS],
        run: () => {
          void useWorkbench.getState().save();
        },
      });

      /**
       * Go to definition, both ways a person tries it: Cmd+F12 on the line, and Cmd+click on
       * it. Nothing is resolved by the editor itself — the resolver already answered, and the
       * editor only carries the answer to the tab that names the symbol.
       */
      instance.addAction({
        id: 'kepler.definition',
        label: 'Go to the _target_ definition',
        keybindings: [module.monaco.KeyMod.CtrlCmd | module.monaco.KeyCode.F12],
        run: () => {
          const position = instance?.getPosition() ?? null;
          const found = position === null ? null : definitionFor(position.lineNumber);
          if (found !== null) openAt(found.file, found.line);
        },
      });

      instance.onMouseDown((event) => {
        if (!event.event.metaKey && !event.event.ctrlKey) return;
        const line = event.target.position?.lineNumber;
        if (line === undefined) return;
        const found = definitionFor(line);
        if (found !== null) openAt(found.file, found.line);
      });

      setLoaded((value) => value + 1);
    });

    return () => {
      cancelled = true;
      instance?.dispose();
      for (const model of models.current.values()) model.dispose();
      models.current.clear();
      editor.current = null;
      library.current = null;
    };
  }, []);

  // One model per tab, created on first sight and kept across switches.
  useEffect(() => {
    const instance = editor.current;
    const module = library.current;
    if (instance === null || module === null) return;
    const state = useWorkbench.getState();
    const current = state.tabs.find((candidate) => candidate.path === state.active);
    if (current === undefined) {
      instance.setModel(null);
      return;
    }
    let model = models.current.get(current.path);
    if (model === undefined) {
      model = module.monaco.editor.createModel(
        current.text,
        module.languageOf(current.path),
        module.monaco.Uri.file(current.path),
      );
      models.current.set(current.path, model);
    }
    if (instance.getModel() !== model) instance.setModel(model);
  }, [active, loaded]);

  // A file something else wrote — a rename, a reload — replaces the buffer it no longer matches.
  useEffect(() => {
    if (active === null || tab === null) return;
    const model = models.current.get(active);
    if (model === undefined) return;
    if (!tab.dirty && model.getValue() !== tab.text) model.setValue(tab.text);
  }, [active, tab?.saved, tab?.text, tab?.dirty, loaded]);

  // A closed tab's model is disposed, so an editor left open all day has one per tab on screen.
  useEffect(() => {
    const open = new Set(useWorkbench.getState().tabs.map((candidate) => candidate.path));
    for (const [path, model] of models.current) {
      if (open.has(path)) continue;
      model.dispose();
      models.current.delete(path);
    }
  }, [tab, loaded]);

  /**
   * The diagnostic: a `_target_` that resolves to no file is underlined where it is written.
   * Only rows written in the tab on screen get a marker; a target in another file is that
   * file's problem to underline, and it is underlined when that file is opened.
   */
  useEffect(() => {
    const module = library.current;
    if (module === null || active === null) return;
    const model = models.current.get(active);
    if (model === undefined) return;
    const markers: MonacoApi.editor.IMarkerData[] = [];
    for (const target of composed?.targets ?? []) {
      if (target.file !== null) continue;
      const entry = composed?.entries.find((candidate) => candidate.path === target.path);
      if (entry === undefined || entry.sourceFile !== active) continue;
      if (entry.sourceLine === null || entry.sourceLine === undefined) continue;
      markers.push({
        severity: module.monaco.MarkerSeverity.Error,
        message: target.reason ?? `\`${target.target}\` resolves to no file`,
        startLineNumber: entry.sourceLine,
        startColumn: 1,
        endLineNumber: entry.sourceLine,
        endColumn: 240,
      });
    }
    module.monaco.editor.setModelMarkers(model, 'kepler-targets', markers);
  }, [active, composed, loaded]);

  /** The discovery scan's diagnostics for this tab, on the lines the evidence names. */
  useEffect(() => {
    const module = library.current;
    if (module === null || active === null) return;
    const model = models.current.get(active);
    if (model === undefined) return;
    module.monaco.editor.setModelMarkers(
      model,
      'kepler-workspace',
      workspaceMarkers(workspaceDiagnostics, active, module.monaco.MarkerSeverity),
    );
  }, [active, loaded, workspaceDiagnostics]);

  /**
   * The launch reader's verdict, read from disk when a launch file is on screen: a `$(find …)`
   * naming a package no `package.xml` declares, an `$(arg …)` with no default, an include that
   * points nowhere. Those are the lines the file fails on, so they get markers; any other file
   * clears the ones this owner set, and a reader that refuses leaves the buffer unmarked rather
   * than showing a stale verdict.
   */
  useEffect(() => {
    const module = library.current;
    if (module === null || active === null) return;
    const model = models.current.get(active);
    if (model === undefined) return;
    if (!isLaunchFile(active)) {
      module.monaco.editor.setModelMarkers(model, 'kepler-launch', []);
      return;
    }
    const read = window.kepler?.launchRead;
    if (read === undefined) return;
    let cancelled = false;
    void read({ file: active })
      .then((reading) => {
        if (cancelled) return;
        module.monaco.editor.setModelMarkers(
          model,
          'kepler-launch',
          launchMarkers(reading, module.monaco.MarkerSeverity),
        );
      })
      .catch(() => {
        if (!cancelled) module.monaco.editor.setModelMarkers(model, 'kepler-launch', []);
      });
    return () => {
      cancelled = true;
    };
  }, [active, loaded, tab?.saved]);

  // The cursor a bindings row asked for, once the tab it named is on screen.
  useEffect(() => {
    const instance = editor.current;
    if (instance === null || reveal === null || reveal.file !== active) return;
    const model = instance.getModel();
    if (model === null) return;
    const line = Math.min(Math.max(reveal.line ?? 1, 1), model.getLineCount());
    instance.revealLineInCenterIfOutsideViewport(line);
    instance.setPosition({ lineNumber: line, column: 1 });
    instance.focus();
  }, [reveal, active, loaded]);

  return (
    <div className="wb-editor" ref={host} data-editor={active === null ? 'empty' : 'open'}>
      {active === null ? (
        <div className="wb-empty" data-wb-empty>
          <KeplerMark size={44} small title="" className="wb-empty-mark" />
          <p className="wb-empty-title">Open a file from the explorer</p>
          <dl className="wb-empty-keys">
            <div><dt>Commands</dt><dd><kbd>⌘</kbd><kbd>K</kbd></dd></div>
            <div><dt>Open folder</dt><dd><kbd>⌘</kbd><kbd>O</kbd></dd></div>
            <div><dt>Terminal</dt><dd><kbd>Tab</kbd></dd></div>
          </dl>
        </div>
      ) : null}
    </div>
  );
}
