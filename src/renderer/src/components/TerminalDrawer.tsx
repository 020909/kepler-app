/**
 * The glue pane, in a drawer from the bottom third.
 *
 * The terminal is the part every editor has; what this pane adds is the bar. A session is
 * opened against the iteration on screen and every line a person submits is kept with it, so
 * the record can answer what a run's config was typed after. The bar says the iteration out
 * loud before anything is typed, and says it is unattached when nothing is selected.
 *
 * xterm is imported the first time the drawer opens rather than at startup, for the same
 * reason Monaco is: the shell's entry chunk should not carry a terminal nobody has asked for.
 */
import { useEffect, useRef, useState, type JSX } from 'react';
import '@xterm/xterm/css/xterm.css';
import { useKeplerStore } from '@renderer/state/store';
import { useWorkbench } from '@renderer/state/workbench';
import type { TerminalSession } from '../../../shared/terminal';

/** The drawer's own name for the pane inside xterm. */
const PANE = 'xterm';

export function TerminalDrawer(): JSX.Element | null {
  const open = useKeplerStore((state) => state.terminalOpen);
  const setOpen = useKeplerStore((state) => state.setTerminalOpen);
  const iterationId = useKeplerStore((state) => state.iterationId);
  const root = useWorkbench((state) => state.root);

  const host = useRef<HTMLDivElement | null>(null);
  const generation = useRef(0);
  const [session, setSession] = useState<TerminalSession | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  /** Bumped when the pane exists, so the bar can say a shell is not just an empty box. */
  const [attached, setAttached] = useState(false);

  useEffect(() => {
    if (!open || root === null) return undefined;
    const kepler = window.kepler;
    if (kepler?.terminalOpen === undefined) {
      setRefusal('this build exposes no terminal');
      return undefined;
    }
    const mine = ++generation.current;
    let cancelled = false;
    let closed = false;
    let sessionId: string | null = null;
    let unsubscribe = (): void => undefined;
    let observer: ResizeObserver | null = null;
    let dispose = (): void => undefined;

    /**
     * The open is deferred one turn so StrictMode's first mount can cancel it: an effect that
     * opened a shell on the spot would start a session the second mount then hides, and a
     * double row in the book reads as a bug in the record rather than in the harness.
     */
    const timer = setTimeout(() => {
      if (cancelled) return;
      void (async () => {
        try {
          const [{ Terminal }, { FitAddon }] = await Promise.all([
            import('@xterm/xterm'),
            import('@xterm/addon-fit'),
          ]);
          if (cancelled || host.current === null) return;
          const term = new Terminal({
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
            fontSize: 12,
            cursorBlink: true,
            scrollback: 2000,
            theme: { background: '#0b0d10', foreground: '#e6e9ef' },
          });
          const fit = new FitAddon();
          term.loadAddon(fit);
          term.open(host.current);
          fit.fit();

          const opened = await kepler.terminalOpen({
            root,
            iteration: iterationId,
            cols: term.cols,
            rows: term.rows,
          });
          if (cancelled) {
            void kepler.terminalClose(opened.id);
            term.dispose();
            return;
          }
          sessionId = opened.id;
          setSession(opened);
          setAttached(true);
          setRefusal(null);

          /** The line being typed, so Enter can hand the shell line to the record. */
          let typed = '';
          term.onData((data) => {
            void kepler.terminalWrite(opened.id, data);
            if (data === '\r') {
              if (typed.trim() !== '') void kepler.terminalCommand(opened.id, typed);
              typed = '';
              return;
            }
            if (data === '\u007f') {
              typed = typed.slice(0, -1);
              return;
            }
            if (data === '\u0003') {
              typed = '';
              return;
            }
            typed += data;
          });

          unsubscribe = kepler.onTerminalOutput((id, data) => {
            if (id === opened.id) term.write(data);
          });
          /** jsdom has no ResizeObserver; the pane still opens, it just cannot re-fit itself. */
          if (typeof ResizeObserver !== 'undefined') {
            observer = new ResizeObserver(() => {
              fit.fit();
              void kepler.terminalResize(opened.id, { cols: term.cols, rows: term.rows });
            });
            observer.observe(host.current);
          }
          term.focus();
          dispose = () => {
            observer?.disconnect();
            unsubscribe();
            term.dispose();
          };
        } catch (reason) {
          if (cancelled) return;
          setRefusal(reason instanceof Error ? reason.message : String(reason));
        }
      })();
    }, 0);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (closed) return;
      closed = true;
      dispose();
      if (sessionId !== null) void kepler.terminalClose(sessionId);
      if (generation.current === mine) setAttached(false);
    };
  }, [open, root, iterationId]);

  if (!open) return null;

  const attachedTo = iterationId === null ? 'no iteration in view' : iterationId;

  return (
    <section className="gx-drawer" data-terminal-drawer={attached ? 'attached' : 'empty'} aria-label="Terminal">
      <div className="gx-bar" data-terminal-bar={session?.id ?? 'none'}>
        <span className="gx-dot" aria-hidden="true" />
        <span className="gx-attached" data-terminal-iteration={iterationId ?? 'none'}>
          shell attached to {attachedTo}
        </span>
        <span className="gx-session mono" data-terminal-session={session?.id ?? 'none'}>
          {session === null ? 'starting' : `${session.argv.join(' ')} in ${session.cwd}`}
        </span>
        <button type="button" className="gx-close" data-terminal-close aria-label="Close the terminal" onClick={() => setOpen(false)}>
          close
        </button>
      </div>
      {refusal === null ? null : (
        <p className="gx-refusal" data-terminal-refusal>
          {refusal}
        </p>
      )}
      {root === null ? (
        <p className="gx-empty" data-terminal-empty>
          open a folder to run a shell in it
        </p>
      ) : null}
      <div className="gx-pane" ref={host} data-terminal-pane={PANE} />
    </section>
  );
}
