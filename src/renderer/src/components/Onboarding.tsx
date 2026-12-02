import { useState, type JSX } from 'react';
import { CLOUD_MODELS_COMING_SOON } from '../../../shared/coming-soon';
import './onboarding.css';

/**
 * The first three minutes: what this is, what it found, and one optional thing.
 *
 * Three steps, each with one job.
 *
 *  1. One sentence and two ways in — open a folder, or open the sample. Nothing else competes.
 *  2. The capability report: what Kepler can say about this folder, what it cannot, and why. An
 *     empty folder gets the honest state rather than a broken one: no robot, no dataset, no run is
 *     a fact about the folder, and the report says so with a way to pick another.
 *  3. A model, optionally. Every step of the product works without one, so this step has a Skip and
 *     it never comes back on its own. A person who skips is not blocked from a single station.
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

export const CAPABILITY_LABELS: Readonly<Record<CapabilityState, string>> = {
  measured: 'Measured',
  unknown: 'Not known',
  refused: 'Refused',
};

export function Onboarding(props: {
  readonly capabilities?: readonly CapabilityRow[];
  readonly modelStatus?: 'absent' | 'present' | 'unreachable';
  readonly onOpenFolder: () => void;
  readonly onOpenSample: () => void;
  readonly onConnectModel?: () => void;
  readonly onDone: () => void;
}): JSX.Element {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const capabilities = props.capabilities ?? [];
  const unknowns = capabilities.filter((row) => row.state !== 'measured');

  return (
    <section className="onboarding" data-onboarding-step={step} aria-label="First launch">
      <div className="onboarding-steps" aria-hidden="true">
        {[1, 2, 3].map((value) => (
          <span key={value} className="onboarding-dot" data-onboarding-dot={value} data-active={value === step} />
        ))}
      </div>

      {step === 1 ? (
        <div className="onboarding-body" data-onboarding-body="welcome">
          <h1 className="onboarding-title">Find the lie in a robot project before it costs you a day.</h1>
          <p className="onboarding-line">Kepler reads a folder, checks the physics claims in it, and shows you which numbers are simulated, which are missing and which do not match.</p>
          <div className="onboarding-actions">
            <button type="button" className="onboarding-primary" data-onboarding-open onClick={() => { props.onOpenFolder(); setStep(2); }}>Open a project</button>
            <button type="button" className="onboarding-secondary" data-onboarding-sample onClick={() => { props.onOpenSample(); setStep(2); }}>Open a sample</button>
          </div>
          <p className="onboarding-foot">Everything runs on this machine. Nothing is uploaded.</p>
        </div>
      ) : null}

      {step === 2 ? (
        <div className="onboarding-body" data-onboarding-body="capability">
          <h1 className="onboarding-title">What this folder can and cannot say</h1>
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
            {props.modelStatus === 'present'
              ? 'A key is already in the keychain. The agent can use it; nothing else needs it.'
              : props.modelStatus === 'unreachable'
                ? 'A key is stored but the endpoint did not answer. Every station still works without it.'
                : 'The agent needs a model to read and propose changes. Every station works without one, so this can wait.'}
          </p>
          <p className="onboarding-line" data-onboarding-coming-soon>
            {CLOUD_MODELS_COMING_SOON}.
          </p>
          <div className="onboarding-actions">
            {props.modelStatus === 'present' ? null : (
              <button type="button" className="onboarding-primary" data-onboarding-connect onClick={props.onConnectModel}>Connect a model</button>
            )}
            <button type="button" className={props.modelStatus === 'present' ? 'onboarding-primary' : 'onboarding-secondary'} data-onboarding-skip onClick={props.onDone}>
              {props.modelStatus === 'present' ? 'Start' : 'Skip for now'}
            </button>
          </div>
          <p className="onboarding-foot">A key is stored in the login keychain and is never written to a settings file.</p>
        </div>
      ) : null}
    </section>
  );
}
