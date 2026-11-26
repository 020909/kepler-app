import { useEffect, useRef, useState, type JSX } from 'react';
import type * as MonacoApi from 'monaco-editor';
import { useWorkbench } from '@renderer/state/workbench';

/** What the editor needs from the Monaco module, loaded the first time a file is opened. */
type EditorModule = typeof import('@renderer/editor/monaco');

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

  useEffect(() => {
    const container = host.current;
    if (container === null) return;
    let cancelled = false;
    let instance: MonacoApi.editor.IStandaloneCodeEditor | null = null;

    void import('@renderer/editor/monaco').then((module) => {
      if (cancelled || host.current === null) return;
      library.current = module;
      instance = module.monaco.editor.create(host.current, {
        value: '',
        theme: 'kepler',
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
        <p className="wb-empty">No file is open. A config opened from the tree composes its values here.</p>
      ) : null}
    </div>
  );
}
