import { useState, type JSX } from 'react';
import { CLOUD_MODELS_COMING_SOON } from '../../../shared/coming-soon';
import { OllamaCard } from './OllamaCard';
import './onboarding.css';

/**
 * The first three minutes: what this is, what it found, and one optional thing.
 *
 * Three steps, each with one job.
 *
 *  1. What you work with, then two ways in — open a folder, or open the sample. Nothing else
 *     competes. The stack, arm and theme are answers this wizard writes down, not a form that
 *     blocks the folder; a person who changes their mind can reopen the wizard without losing the
 *     folder they opened.
 *  2. The capability report and the machine's readiness: what Kepler can say about this folder,
 *     what it cannot, and which of local / Kaggle / Hugging Face / SSH is actually configured. A
 *     readiness row is never green because a feature exists; it is green only when the setting it
 *     names was found.
 *  3. A model, optionally. Every step of the product works without one, so this step has a Skip
 *     and it never comes back on its own. A person who skips is not blocked from a single station.
 */

export type CapabilityState = 'measured' | 'unknown' | 'refused';

export interface CapabilityRow {
  readonly label: string;
  readonly state: CapabilityState;
  /** What the report found, in one sentence. */
  readonly sentence: string;
  /** The file or check the sentence came from, when it came from one. */
  readonly source?: string;
}

export type StackChoice = 'lerobot' | 'ros2' | 'isaac' | 'other';
export type ReadinessState = 'ready' | 'not-configured' | 'unverified' | 'unreachable';

export interface ReadinessRow {
  readonly id: 'local' | 'kaggle' | 'hugging-face' | 'ssh' | string;
  readonly label: string;
  readonly state: ReadinessState;
  /** What was found, and the setting or command that would make it ready when it is not. */
  readonly sentence: string;
}

export interface OnboardingProps {
  readonly capabilities?: readonly CapabilityRow[];
  readonly modelStatus?: 'absent' | 'present' | 'unreachable';
  readonly onOpenFolder: () => void;
  readonly onOpenSample?: () => void;
  readonly onConnectModel?: () => void;
  readonly onDone: () => void;
  /** The machine and the places a run can go, as the readiness check found them. */
  readonly readiness?: readonly ReadinessRow[];
  /** The answer already stored, when the wizard is reopened rather than shown for the first time. */
  readonly stack?: StackChoice;
  readonly arm?: string;
  readonly onStack?: (stack: StackChoice) => void;
  readonly onArm?: (arm: string) => void;
  readonly onTheme?: (theme: 'dark' | 'light') => void;
  /** Renders a Start over control and is told when it was pressed; the folder is untouched. */
  readonly onReopen?: () => void;
  /** Opens at step one even when the caller's own state says the wizard had finished. */
  readonly reopen?: boolean;
}

export const CAPABILITY_LABELS: Readonly<Record<CapabilityState, string>> = {
  measured: 'Measured',
  unknown: 'Not known',
  refused: 'Refused',
};

export const READINESS_LABELS: Readonly<Record<ReadinessState, string>> = {
  ready: 'Ready',
  'not-configured': 'Not configured',
  unverified: 'Not verified',
  unreachable: 'Unreachable',
};

const STACKS: readonly { readonly id: StackChoice; readonly label: string; readonly detail: string }[] = [
  { id: 'lerobot', label: 'LeRobot', detail: 'datasets, policies and model tests' },
  { id: 'ros2', label: 'ROS 2', detail: 'bags, topics and robot bring-up' },
  { id: 'isaac', label: 'Isaac', detail: 'Isaac Lab, Newton and Cosmos jobs' },
  { id: 'other', label: 'Something else', detail: 'folders and runs of your own' },
];

/** The sentence that says what step two will read, so the sample is not a black box. */
const DATASET_CHECK =
  'Kepler will read the dataset index, count its episodes and frames, check cadence, columns and image sizes, and name any episode that cannot be explained by its own files.';

export function Onboarding(props: OnboardingProps): JSX.Element {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [stack, setStack] = useState<StackChoice>(props.stack ?? 'lerobot');
  const [arm, setArm] = useState(props.arm ?? '');
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  /** A local Ollama model chosen on this step; the card owns the write, the step owns the copy. */
  const [localModel, setLocalModel] = useState<string | null>(null);
  const hasModel = props.modelStatus === 'present' || localModel !== null;
  const capabilities = props.capabilities ?? [];
  const readiness = props.readiness ?? [];
  const unknowns = capabilities.filter((row) => row.state !== 'measured');

  const chooseStack = (next: StackChoice): void => {
    setStack(next);
    props.onStack?.(next);
  };

  const chooseTheme = (next: 'dark' | 'light'): void => {
    setTheme(next);
    props.onTheme?.(next);
  };

  const restart = (): void => {
    setStep(1);
    props.onReopen?.();
  };

  return (
    <section
      className="onboarding"
      data-onboarding-step={step}
      data-onboarding-stack={stack}
      data-onboarding-arm={arm}
      aria-label="First launch"
    >
      <div className="onboarding-head">
        <div className="onboarding-steps" aria-hidden="true">
          {[1, 2, 3].map((value) => (
            <span key={value} className="onboarding-dot" data-onboarding-dot={value} data-active={value === step} />
          ))}
        </div>
        {props.onReopen === undefined ? null : (
          <button type="button" className="onboarding-reopen" data-onboarding-reopen onClick={restart}>
            Start over
          </button>
        )}
      </div>

      {step === 1 ? (
        <div className="onboarding-body" data-onboarding-body="welcome">
          <h1 className="onboarding-title">Find the lie in a robot project before it costs you a day.</h1>
          <p className="onboarding-line">Kepler reads a folder, checks the physics claims in it, and shows you which numbers are simulated, which are missing and which do not match.</p>

          <div className="onboarding-choice" data-onboarding-stack-choice>
            <p className="onboarding-choice-label">What do you work with?</p>
            <div className="onboarding-choice-row" role="group" aria-label="Stack">
              {STACKS.map((one) => (
                <button
                  key={one.id}
                  type="button"
                  className="onboarding-chip"
                  data-onboarding-stack-option={one.id}
                  aria-pressed={stack === one.id}
                  title={one.detail}
                  onClick={() => chooseStack(one.id)}
                >
                  {one.label}
                </button>
              ))}
            </div>
          </div>

          <div className="onboarding-choice">
            <label className="onboarding-choice-label" htmlFor="onboarding-arm">Robot arm, if you have one</label>
            <input
              id="onboarding-arm"
              className="onboarding-input"
              data-onboarding-arm-input
              value={arm}
              placeholder="SO-101, UR5e, …"
              autoComplete="off"
              onChange={(event) => {
                setArm(event.target.value);
                props.onArm?.(event.target.value);
              }}
            />
          </div>

          <div className="onboarding-choice">
            <p className="onboarding-choice-label">Appearance</p>
            <div className="onboarding-choice-row" role="group" aria-label="Theme">
              {(['dark', 'light'] as const).map((one) => (
                <button
                  key={one}
                  type="button"
                  className="onboarding-chip"
                  data-onboarding-theme={one}
                  aria-pressed={theme === one}
                  onClick={() => chooseTheme(one)}
                >
                  {one === 'dark' ? 'Dark' : 'Light'}
                </button>
              ))}
            </div>
          </div>

          <div className="onboarding-actions">
            <button type="button" className="onboarding-primary" data-onboarding-open onClick={() => { props.onOpenFolder(); setStep(2); }}>Open a project</button>
            {props.onOpenSample === undefined ? null : (
              <button type="button" className="onboarding-secondary" data-onboarding-sample onClick={() => { props.onOpenSample?.(); setStep(2); }}>Open a sample</button>
            )}
          </div>
          <p className="onboarding-foot">Opening a folder reads it on this Mac. A test you start later sends only what its chosen runner needs.</p>
        </div>
      ) : null}

      {step === 2 ? (
        <div className="onboarding-body" data-onboarding-body="capability">
          <h1 className="onboarding-title">What this folder can and cannot say</h1>
          <p className="onboarding-line" data-onboarding-dataset>{DATASET_CHECK}</p>
          {capabilities.length === 0 ? (
            <p className="onboarding-line" data-onboarding-empty>
              This folder holds no robot, no dataset and no run, so there is nothing to check yet. That is what it is; nothing here is broken.
            </p>
          ) : (
            <ul className="onboarding-rows" data-onboarding-capabilities>
              {capabilities.map((row) => (
                <li className="onboarding-row" key={row.label} data-capability={row.label} data-capability-state={row.state}>
                  <span className="onboarding-row-label">{row.label}</span>
                  <span className="onboarding-row-state" data-state-word={row.state}>{CAPABILITY_LABELS[row.state]}</span>
                  <span className="onboarding-row-sentence">{row.sentence}</span>
                  {row.source === undefined ? null : <span className="onboarding-row-source">{row.source}</span>}
                </li>
              ))}
            </ul>
          )}
          {unknowns.length === 0 ? null : (
            <p className="onboarding-line" data-onboarding-unknowns>
              {unknowns.length} of {capabilities.length} could not be established from the files in this folder. Each row says which file would settle it.
            </p>
          )}

          {readiness.length === 0 ? null : (
            <section className="onboarding-readiness" data-onboarding-readiness aria-label="Machine readiness">
              <h2 className="onboarding-readiness-title">Where a run can go</h2>
              <ul className="onboarding-rows">
                {readiness.map((row) => (
                  <li
                    className="onboarding-row onboarding-readiness-row"
                    key={row.id}
                    data-readiness={row.id}
                    data-readiness-state={row.state}
                  >
                    <span className="onboarding-row-label">{row.label}</span>
                    <span className="onboarding-row-state" data-state-word={row.state}>{READINESS_LABELS[row.state]}</span>
                    <span className="onboarding-row-sentence">{row.sentence}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="onboarding-actions">
            <button type="button" className="onboarding-primary" data-onboarding-continue onClick={() => setStep(3)}>Continue</button>
            <button type="button" className="onboarding-secondary" data-onboarding-other onClick={props.onOpenFolder}>Choose another folder</button>
          </div>
        </div>
      ) : null}

      {step === 3 ? (
        <div className="onboarding-body" data-onboarding-body="model">
          <h1 className="onboarding-title">Connect a model, or don't</h1>
          <p className="onboarding-line">
            {localModel !== null
              ? `Kepler will ask ${localModel} through the Ollama on this machine; no key is involved and nothing leaves the machine.`
              : props.modelStatus === 'present'
                ? 'A key is already in the keychain. The agent can use it; nothing else needs it.'
                : props.modelStatus === 'unreachable'
                  ? 'A key is stored but the endpoint did not answer. Every station still works without it.'
                  : 'The agent needs a model to read and propose changes. Every station works without one, so this can wait.'}
          </p>
          <p className="onboarding-line" data-onboarding-coming-soon>
            {CLOUD_MODELS_COMING_SOON}.
          </p>
          {/* B4: a local Ollama, detected rather than typed; a key is only needed for cloud models. */}
          <OllamaCard onUse={setLocalModel} />
          <div className="onboarding-actions">
            {hasModel || props.onConnectModel === undefined ? null : (
              <button type="button" className="onboarding-primary" data-onboarding-connect onClick={props.onConnectModel}>Connect a model</button>
            )}
            <button type="button" className={hasModel ? 'onboarding-primary' : 'onboarding-secondary'} data-onboarding-skip onClick={props.onDone}>
              {hasModel ? 'Start' : 'Skip for now'}
            </button>
          </div>
          <p className="onboarding-foot">A key is stored in the login keychain and is never written to a settings file.</p>
        </div>
      ) : null}
    </section>
  );
}
