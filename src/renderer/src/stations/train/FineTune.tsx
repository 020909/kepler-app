import { useState, type JSX } from 'react';
import { useWorkbench } from '@renderer/state/workbench';
import { useKeplerStore } from '@renderer/state/store';
import { refusalSentence } from '../../../../shared/refusal.ts';
import { BENCHMARKS, type BenchmarkId } from '../../../../shared/model-test.ts';
import '../compare/modeltest.css';

/**
 * Fine-tune on a few demonstrations, then test (K31, M3), from Train's header.
 *
 * One Kaggle job: LeRobot's own trainer fine-tunes the base model on the chosen episodes of a Hub
 * dataset, then the base and the fine-tuned checkpoint run on the same benchmark episodes with the
 * sequential stop. The result lands in Evaluate's model tests, named "<base> fine-tuned on <dataset>".
 */
export function FineTuneSheet(): JSX.Element {
  const bridge = typeof window === 'undefined' ? undefined : window.kepler;
  const project = useWorkbench((state) => state.root);
  const [open, setOpen] = useState(false);
  const [model, setModel] = useState('lerobot/smolvla_base');
  const [dataset, setDataset] = useState('lerobot/libero');
  const [episodes, setEpisodes] = useState('0-9');
  const [steps, setSteps] = useState(2000);
  const [benchmark, setBenchmark] = useState<BenchmarkId>('libero-spatial');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  /** "0-9, 12" → [0..9, 12]; anything else is a refusal said back in one line. */
  const parsed = (): number[] | null => {
    if (episodes.trim() === '') return null;
    const out: number[] = [];
    for (const part of episodes.split(',').map((piece) => piece.trim()).filter(Boolean)) {
      const range = /^(\d+)\s*-\s*(\d+)$/.exec(part);
      if (range !== null) for (let i = Number(range[1]); i <= Number(range[2]); i += 1) out.push(i);
      else if (/^\d+$/.test(part)) out.push(Number(part));
      else throw new Error(`"${part}" is not an episode or a range like 0-9`);
    }
    return out;
  };

  const start = async (): Promise<void> => {
    if (typeof bridge?.modelTestFineTune !== 'function') return;
    setBusy(true);
    setNote(null);
    try {
      const picked = BENCHMARKS.find((entry) => entry.id === benchmark)!;
      await bridge.modelTestFineTune({
        request: { modelId: model.trim(), revision: null, benchmark, episodes: picked.tasks === 1 ? 50 : 5, seed: 1000, runner: 'kaggle' },
        train: { dataset: dataset.trim(), episodes: parsed(), steps },
        project,
      });
      setOpen(false);
      useKeplerStore.getState().setStation('evaluate');
    } catch (error) {
      setNote(refusalSentence(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <details className="model-test-open" data-finetune open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary title="Fine-tune a Hub model on a few demonstrations with LeRobot on a free Kaggle T4, then test it against the base on the same episodes">Fine-tune</summary>
      {open ? (
        <div className="model-test-sheet" data-finetune-sheet>
          <p className="model-test-label">Base model</p>
          <input className="model-test-search" value={model} aria-label="Base model" onChange={(event) => setModel(event.currentTarget.value)} />
          <p className="model-test-label">Demonstrations</p>
          <input className="model-test-search" value={dataset} aria-label="Hub dataset" onChange={(event) => setDataset(event.currentTarget.value)} />
          <input className="model-test-search" value={episodes} aria-label="Episodes" title="Episodes to train on, such as 0-9 or 0, 3, 7; empty for all" onChange={(event) => setEpisodes(event.currentTarget.value)} />
          <div className="model-test-switches">
            <div className="model-test-switch" role="group" aria-label="Steps">
              {[500, 2000, 5000].map((count) => (
                <button key={count} type="button" aria-pressed={steps === count} onClick={() => setSteps(count)}>{`${count} steps`}</button>
              ))}
            </div>
            <div className="model-test-switch" role="group" aria-label="Test on">
              {BENCHMARKS.filter((entry) => entry.id === 'pusht' || entry.id === 'libero-spatial').map((entry) => (
                <button key={entry.id} type="button" aria-pressed={benchmark === entry.id} onClick={() => setBenchmark(entry.id)}>
                  {entry.title}
                </button>
              ))}
            </div>
          </div>
          <div className="model-test-run">
            <span className="model-test-budget" title="Training time on a T4 is not measured yet; Kepler counts it against the week as it runs and Kaggle's own limit is final.">
              Kaggle T4 · training time not measured yet
            </span>
            <button type="button" className="model-test-go" data-finetune-run disabled={busy} onClick={() => void start()}>
              {busy ? 'Starting' : 'Fine-tune and test'}
            </button>
          </div>
          {note === null ? null : (
            <p className="model-test-note" title={note}>
              {note}
            </p>
          )}
        </div>
      ) : null}
    </details>
  );
}
