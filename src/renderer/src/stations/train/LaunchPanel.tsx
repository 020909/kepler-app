import { useState, type JSX } from 'react';
import { attemptLine, canStart, commandLine, nextStartStep, type AttemptView, type StartStep } from './launch';

export interface LaunchAbsentProps {
  /** Puts the cursor in the Run bar, which is the only surface that can create an attempt. */
  readonly onCompose?: () => void;
}

/**
 * No attempt exists because no command has been started.
 *
 * The old surface opened on a fixture named `attempt 414` and printed a command that no process
 * would ever run, which is the one kind of lie this product cannot contain: a launch screen that
 * shows a run before anybody asked for one. The honest state is four words, one line and the one
 * action that leads somewhere, and the Run bar beside it is where a real attempt begins.
 */
export function LaunchAbsent({ onCompose }: LaunchAbsentProps): JSX.Element {
  return (
    <section className="launch launch-absent" data-launch="none" aria-label="Launch">
      <header className="launch-head">
        <p className="launch-attempt">No attempt yet</p>
      </header>
      <p className="launch-hint k-visually-hidden">A run starts from the command in Run.</p>
      <footer className="launch-foot">
        <button type="button" className="launch-start" onClick={() => onCompose?.()}>
          Compose a command
        </button>
      </footer>
    </section>
  );
}

export interface LaunchPanelProps {
  readonly attempt: AttemptView;
  /** Runs the attempt. Only called from the confirm step. */
  readonly onStart?: (attempt: AttemptView) => void;
  /** The clock the elapsed line reads. Fixed in a render, live in the application. */
  readonly nowMs?: number;
}

/**
 * The launch surface: the command it will run, what that costs, and what happened.
 *
 * The command is printed verbatim and in full, because the application must never run
 * something it cannot show; a line wrapping over three rows is the price of that rule and
 * it is worth it. Start is two acts, so a stray click cannot spend a GPU day.
 *
 * The state that matters most is `unknown`. An attempt whose process nobody can see may
 * still be alive on a cluster, so the surface says exactly that instead of calling it
 * failed: a stale claim wearing the clothes of a fresh one is the failure this product
 * exists to catch.
 */
export function LaunchPanel({ attempt, onStart, nowMs = Date.now() }: LaunchPanelProps): JSX.Element {
  const [step, setStep] = useState<StartStep>('idle');
  const ready = canStart(attempt);

  return (
    <section
      className="launch"
      data-launch={attempt.state}
      data-can-start={ready ? 'yes' : 'no'}
      aria-label="Launch"
    >
      <header className="launch-head">
        <p className="launch-attempt mono">{attempt.plan.attemptId}</p>
        <p className="launch-state mono">{attemptLine(attempt, nowMs)}</p>
      </header>

      <div className="launch-command" data-command>
        <p className="launch-label">the command that will run</p>
        <pre className="launch-argv mono">{commandLine(attempt.plan)}</pre>
        <p className="launch-cwd mono">{`in ${attempt.plan.cwd} · against ${attempt.plan.configFile}`}</p>
      </div>

      <footer className="launch-foot">
        {step === 'confirm' ? (
          <>
            <p className="launch-confirm" data-confirm="ready">
              {`confirm: this creates ${attempt.plan.attemptId} and starts the fit`}
            </p>
            <button
              type="button"
              className="launch-run mono"
              onClick={() => {
                setStep('idle');
                onStart?.(attempt);
              }}
            >
              confirm and start
            </button>
            <button type="button" className="launch-cancel mono" onClick={() => setStep('idle')}>
              back
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="launch-start mono"
              disabled={!ready}
              onClick={() => setStep(nextStartStep(step))}
            >
              start
            </button>
            <p className="launch-hint">
              {ready
                ? 'Runs exactly as shown'
                : 'nothing is started from here while this attempt is not in a startable state'}
            </p>
          </>
        )}
      </footer>
    </section>
  );
}
