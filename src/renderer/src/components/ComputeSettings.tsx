import type { JSX } from 'react';
import { localLerobotSupport } from '../../../shared/environment';
import { SettingsRow, SettingsSection } from './ui/settings-layout';

/**
 * K31 (M5): where jobs can run. Kaggle is the one in use (free, about 30 GPU hours a week); this
 * machine runs LeRobot where PyTorch 2.7+ installs; the paid targets are listed so a person knows
 * they exist, and stay off: Kepler spends no money without a yes.
 */
const PAID = [
  { id: 'hf-jobs', name: 'Hugging Face Jobs', sentence: 'Paid per minute on Hugging Face hardware. Off: Kepler spends no money until you approve it.' },
  { id: 'modal', name: 'Modal', sentence: 'Paid serverless GPUs. Off: Kepler spends no money until you approve it.' },
  { id: 'ssh', name: 'Your own machine over SSH', sentence: 'A campus GPU box or lab workstation, reached with your ~/.ssh keys (never a password). Choose "Your machine" when testing a model; the job builds its own LeRobot environment there and spends no Kaggle time.' },
] as const;

export function ComputeSection({ kaggleReady }: { readonly kaggleReady: boolean | null }): JSX.Element {
  const bridge = typeof window === 'undefined' ? undefined : window.kepler;
  const local = bridge === undefined ? null : localLerobotSupport(`${bridge.platform}-${bridge.arch ?? ''}`);
  return (
    <SettingsSection id="settings-compute" title="Compute">
      <SettingsRow
        title={<span className="tools-name"><span className="tools-dot" data-on={kaggleReady === true ? 'yes' : 'no'} aria-hidden="true" />Kaggle</span>}
        description={
          <span className="clamp-1" title="Model tests and fine-tunes run as Kaggle notebooks on a free T4. The quota is about 30 GPU hours a week and resets Saturday 00:00 UTC; Kepler counts only its own jobs.">
            {kaggleReady === null ? 'Reading…' : kaggleReady ? 'In use · free T4, about 30 h a week' : 'Add your Kaggle key above to use it'}
          </span>
        }
      />
      <SettingsRow
        title={<span className="tools-name"><span className="tools-dot" data-on={local?.ok === true ? 'yes' : 'no'} aria-hidden="true" />This machine</span>}
        description={
          <span className="clamp-1" title={local === null ? '' : local.ok ? 'LeRobot 0.7.0 installs here on the first local model test.' : local.sentence}>
            {local === null ? 'Not in this window' : local.ok ? 'Runs LeRobot locally' : local.line}
          </span>
        }
      />
      {PAID.map((target) => (
        <SettingsRow
          key={target.id}
          title={<span className="tools-name"><span className="tools-dot" data-on={target.id === 'ssh' ? 'yes' : 'no'} aria-hidden="true" />{target.name}</span>}
          description={<span className="clamp-1" title={target.sentence} data-compute-target={target.id}>{target.id === 'ssh' ? 'Ready · pick "Your machine" in Test a model' : 'Paid · off'}</span>}
        />
      ))}
    </SettingsSection>
  );
}
