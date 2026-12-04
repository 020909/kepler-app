import { useEffect, useRef, useState, type JSX } from 'react';
import { useWorkbench } from '@renderer/state/workbench';
import { useKeplerStore } from '@renderer/state/store';
import { refusalSentence } from '../../../../shared/refusal.ts';
import type { HubCard, HubDatasetInfo, HubPart } from '../../../../shared/hub.ts';
import '../compare/modeltest.css';

/**
 * Import a dataset from the Hugging Face Hub (K31, M2): search, read its card without its data, pick
 * the parts, and fetch them into the project with every file verified as it lands. The size of each
 * part is said before anything is downloaded, and a gated dataset says it needs a token.
 *
 * The backend existed (hubSearch, hubInspect, hubFetch) and no screen used it; this is that screen,
 * as a pill and a floating panel in Data's header, in Evaluate's Test a model manner.
 */

function bytes(count: number): string {
  if (count >= 1e9) return `${(count / 1e9).toFixed(1)} GB`;
  if (count >= 1e6) return `${(count / 1e6).toFixed(0)} MB`;
  return `${Math.max(1, Math.round(count / 1e3))} KB`;
}

function downloads(count: number): string {
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1).replace(/\.0$/, '')}M downloads`;
  if (count >= 1000) return `${Math.round(count / 1000)}k downloads`;
  return `${count} downloads`;
}

export function HubImport(): JSX.Element {
  const bridge = typeof window === 'undefined' ? undefined : window.kepler;
  const project = useWorkbench((state) => state.root);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('lerobot');
  const [results, setResults] = useState<readonly HubCard[]>([]);
  const [picked, setPicked] = useState<HubDatasetInfo | null>(null);
  const [parts, setParts] = useState<readonly HubPart[]>(['meta', 'data']);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const input = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open || typeof bridge?.hubSearch !== 'function') return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void bridge
        .hubSearch({ query, limit: 8 })
        .then((answer) => {
          if (cancelled) return;
          setResults(answer.results);
          setNote(answer.refusal);
        })
        .catch((error: unknown) => !cancelled && setNote(refusalSentence(error)));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [bridge, open, query]);

  const inspect = async (id: string): Promise<void> => {
    if (typeof bridge?.hubInspect !== 'function') return;
    setBusy('Reading the card');
    setNote(null);
    try {
      setPicked(await bridge.hubInspect({ id }));
    } catch (error) {
      setNote(refusalSentence(error));
    } finally {
      setBusy(null);
    }
  };

  const fetchIt = async (): Promise<void> => {
    if (picked === null || project === null || typeof bridge?.hubFetch !== 'function') return;
    const folder = `${project.replace(/[\\/]+$/, '')}/datasets/${picked.id.replace('/', '__')}`;
    setBusy('Fetching');
    setNote(null);
    try {
      const answer = await bridge.hubFetch({ id: picked.id, folder, part: parts });
      setNote(answer.sentence);
      await useKeplerStore.getState().openDataset(folder);
      setOpen(false);
    } catch (error) {
      setNote(refusalSentence(error));
    } finally {
      setBusy(null);
    }
  };

  const size = picked === null ? 0 : parts.reduce((sum, part) => sum + picked.parts[part].bytes, 0);

  return (
    <details className="model-test-open hub-import" data-hub-import open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary title="Bring a LeRobot dataset from the Hugging Face Hub into this project">Import from Hub</summary>
      {open ? (
        <div className="model-test-sheet" data-hub-import-sheet>
          <input
            ref={input}
            className="model-test-search"
            type="search"
            aria-label="Search Hugging Face datasets"
            placeholder="Search Hugging Face datasets"
            value={query}
            onChange={(event) => {
              setQuery(event.currentTarget.value);
              setPicked(null);
            }}
          />
          <ul className="model-test-models" aria-label="Datasets">
            {(picked === null ? results : results.filter((card) => card.id === picked.id)).map((card) => (
              <li key={card.id}>
                <button type="button" className="model-test-model" aria-pressed={picked?.id === card.id} data-hub-dataset={card.id} onClick={() => void inspect(card.id)}>
                  <span className="model-test-model-id">{card.id}</span>
                  <span className="model-test-model-line">{`${card.licence ?? 'no licence'} · ${downloads(card.downloads)}${card.gated ? ' · gated' : ''}`}</span>
                </button>
              </li>
            ))}
          </ul>
          {picked === null ? null : (
            <>
              <p className="model-test-label" title={`${picked.id} at ${picked.revision ?? 'its default branch'}`}>
                {[
                  picked.totalEpisodes === null ? null : `${picked.totalEpisodes} episodes`,
                  picked.fps === null ? null : `${picked.fps} fps`,
                  picked.robotType,
                  picked.codebaseVersion,
                ]
                  .filter((part): part is string => part !== null && part !== '')
                  .join(' · ')}
              </p>
              <div className="model-test-switch" role="group" aria-label="Parts">
                {(['meta', 'data', 'videos'] as const).map((part) => (
                  <button
                    key={part}
                    type="button"
                    aria-pressed={parts.includes(part)}
                    disabled={part === 'meta'}
                    title={`${picked.parts[part].files} files, ${bytes(picked.parts[part].bytes)}`}
                    onClick={() => setParts(parts.includes(part) ? parts.filter((entry) => entry !== part) : [...parts, part])}
                  >
                    {`${part === 'meta' ? 'Metadata' : part === 'data' ? 'Data' : 'Videos'} · ${bytes(picked.parts[part].bytes)}`}
                  </button>
                ))}
              </div>
              <div className="model-test-run">
                <span className="model-test-budget" title={project === null ? 'Open a project first: the dataset lands in its datasets folder.' : `Into ${project}/datasets`}>
                  {project === null ? 'Open a project first' : `${bytes(size)} into this project`}
                </span>
                <button type="button" className="model-test-go" data-hub-fetch disabled={project === null || busy !== null || picked.gated} title={picked.gated ? 'This dataset is gated: accept its terms on huggingface.co and add your token in Settings.' : 'Fetch and verify every file'} onClick={() => void fetchIt()}>
                  {busy ?? 'Import'}
                </button>
              </div>
            </>
          )}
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
