import { useEffect, useMemo, useRef, useState, type JSX } from 'react';
import type { AttemptRecord, LaunchPlan } from '../../../../shared/attempt';
import {
  composeArgv,
  frameworkOf,
  parseOverrides,
  runId,
  splitCommandLine,
  type Framework,
} from '../../../../shared/runbar';
import { useWorkbench } from '@renderer/state/workbench';
import { commandLine } from './launch';

/** The channel the run bar needs: one call that creates the attempt and starts it. */
type LaunchChannel = ((plan: LaunchPlan) => Promise<AttemptRecord>) | undefined;
type ReadChannel = ((id: string) => Promise<AttemptRecord>) | undefined;

const FRAMEWORK_WORDS: Record<Framework, string> = {
  hydra: 'Hydra: settings are written key=value',
  draccus: 'draccus: settings are written --flag value',
  shell: 'Plain command',
};

/** Where the drawer's first command comes from: a capture names one on the hash, a person pastes one. */
function fromHash(name: string): string {
  if (typeof window === 'undefined') return '';
  return new URLSearchParams(window.location.hash.replace(/^#/, '')).get(name) ?? '';
}

/**
 * The run bar: a pasted command, the settings a person changes, and the argv that runs.
 *
 * The command is printed as it will be executed, before anything starts, and the trick is that
 * this is the same argv the portable record stores: the run bar composes it, the launcher runs
 * exactly it, and the attempt row keeps it with the exit code. A run button that runs something
 * other than what it printed is the one failure this surface cannot have, so the composed line
 * comes from a pure function and the printed text comes from the same array the launcher gets.
 */
export function RunBar(): JSX.Element {
  const [line, setLine] = useState(() => fromHash('run'));
  const [settings, setSettings] = useState(() => fromHash('set'));
  const [started, setStarted] = useState<AttemptRecord | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [step, setStep] = useState<'idle' | 'confirm'>('idle');
  /** The folder the command runs in: the project the window has open, unless a capture named one. */
  const projectRoot = useWorkbench((state) => state.root);
  const cwd = fromHash('cwd') !== '' ? fromHash('cwd') : (projectRoot ?? '.');
  const poll = useRef<number | null>(null);

  const base = useMemo(() => splitCommandLine(line), [line]);
  const framework = useMemo(() => frameworkOf(base), [base]);
  const parsed = useMemo(() => parseOverrides(settings), [settings]);
  const composed = useMemo(
    () => composeArgv(base, parsed.overrides, framework),
    [base, parsed.overrides, framework],
  );
  const plan = (attemptId: string): LaunchPlan => ({
    attemptId,
    argv: composed.argv,
    cwd,
    configFile: fromHash('config'),
  });
  const composedLine = composed.refusal === null && composed.argv.length > 0 ? commandLine(plan('preview')) : null;
  const ready =
    composed.refusal === null && parsed.refusals.length === 0 && composed.argv.length > 0 && started === null;

  /** The attempt's own end, read back from the book rather than assumed from the start. */
  useEffect(() => {
    if (started === null) return undefined;
    if (started.state !== 'starting' && started.state !== 'running') return undefined;
    const read = (window.kepler as { attempt?: ReadChannel } | undefined)?.attempt;
    if (typeof read !== 'function') return undefined;
    const id = started.id;
    const timer = window.setInterval(() => {
      void read(id)
        .then((next) => {
          if (next.state === 'starting' || next.state === 'running') return;
          setStarted(next);
        })
        .catch(() => undefined);
    }, 500);
    poll.current = timer;
    return () => window.clearInterval(timer);
  }, [started]);

  useEffect(() => () => {
    if (poll.current !== null) window.clearInterval(poll.current);
  }, []);

  const start = (): void => {
    const launch = (window.kepler as { launch?: LaunchChannel } | undefined)?.launch;
    if (typeof launch !== 'function') {
      setRefusal('nothing started: this build exposes no launcher');
      return;
    }
    if (composed.refusal !== null || composed.argv.length === 0) return;
    setStep('idle');
    setRefusal(null);
    void launch(plan(runId(composed.argv, Date.now().toString(36))))
      .then((record) => setStarted(record))
      .catch((reason: unknown) => {
        setRefusal(`the launcher refused: ${reason instanceof Error ? reason.message : String(reason)}`);
      });
  };

  const attemptLineText =
    started === null
      ? null
      : `attempt ${started.id} · ${started.state}${started.exitCode === null ? '' : ` · exit ${started.exitCode}`}`;

  return (
    <section className="runbar" data-runbar={started === null ? 'composing' : 'started'} aria-label="Run a command">
      <header className="runbar-head t-widget-head">
        <p className="runbar-title t-widget-label">Run</p>
        <p className="runbar-framework t-widget-meta" data-runbar-framework={framework}>
          {FRAMEWORK_WORDS[framework]}
        </p>
      </header>

      <label className="runbar-field">
        <span className="runbar-label k-visually-hidden">the command</span>
        <input
          className="runbar-input mono"
          name="runbar-command"
          placeholder="Command to run"
          spellCheck={false}
          data-runbar-command
          value={line}
          onChange={(event) => {
            setLine(event.target.value);
            setStarted(null);
          }}
        />
      </label>

      {/* Settings fold behind one line, as Antigravity keeps the composer to one field (K29). */}
      <details className="runbar-more" data-runbar-more>
        <summary className="runbar-more-summary">Settings</summary>
      <label className="runbar-field">
        <span className="runbar-label k-visually-hidden">settings, one per line</span>
        <textarea
          className="runbar-settings mono"
          name="runbar-settings"
          rows={3}
          spellCheck={false}
          placeholder="Settings, one per line"
          data-runbar-settings
          value={settings}
          onChange={(event) => {
            setSettings(event.target.value);
            setStarted(null);
          }}
        />
      </label>
      </details>

      <div
        className="runbar-command"
        data-composed={composedLine === null ? 'no' : 'yes'}
        data-same-as-typed={composedLine !== null && composedLine.trim() === line.trim() ? 'yes' : 'no'}
        data-cwd-known={cwd === '.' ? 'no' : 'yes'}
      >
        <p className="runbar-label k-visually-hidden">the command that will run</p>
        <pre className="runbar-argv mono" data-runbar-argv>
          {composedLine ?? 'Nothing to run yet'}
        </pre>
        {/* A long folder is shortened to its last two parts; the whole path is on hover. */}
        <p className="runbar-cwd mono" data-runbar-cwd title={cwd}>
          {`in ${cwd.split('/').filter(Boolean).length > 2 ? `…/${cwd.split('/').filter(Boolean).slice(-2).join('/')}` : cwd}`}
        </p>
      </div>

      {[...parsed.refusals, ...(composed.refusal === null ? [] : [composed.refusal]), ...(refusal === null ? [] : [refusal])].map(
        (sentence) => (
          <p className="runbar-refusal mono" key={sentence} data-runbar-refusal>
            {sentence}
          </p>
        ),
      )}

      <footer className="runbar-foot">
        {step === 'confirm' ? (
          <>
            <p className="runbar-confirm mono" data-runbar-confirm="ready">
              {'confirm: this creates an attempt and starts the command above'}
            </p>
            <button type="button" className="runbar-start" data-runbar-confirm-start onClick={start}>
              Confirm and run
            </button>
            <button type="button" className="runbar-cancel" onClick={() => setStep('idle')}>
              Back
            </button>
          </>
        ) : (
          <button
            type="button"
            className="runbar-start"
            disabled={!ready}
            data-runbar-start
            onClick={() => setStep('confirm')}
          >
            Run
          </button>
        )}
        <p className="runbar-attempt mono" data-runbar-attempt={started?.id ?? 'none'}>
          {attemptLineText ?? 'Not run yet'}
        </p>
      </footer>
    </section>
  );
}
