import { useEffect, useState, type JSX } from 'react';
import type { OllamaProbe } from '../../../main/agent/ollama.ts';
import { DEFAULT_BASE_URL } from '../../../shared/agent.ts';
import { refusalSentence } from '../../../shared/refusal.ts';
import './ollama.css';

/**
 * Ollama, one click (B4).
 *
 * A person who already runs Ollama should not have to type a base URL and a model name: the card
 * asks the local server what it has, lists the tags it answered with, and a Use button sets the
 * provider to the local Ollama shape with no key. When nothing answers, it says so and prints the two
 * commands that would start it; it never claims detection without a parsed tag list. The card never
 * starts a server and never downloads a model on its own.
 */
export function OllamaCard({ onUse }: { readonly onUse?: (model: string) => void } = {}): JSX.Element {
  const bridge = typeof window === 'undefined' ? undefined : window.kepler;
  const [probe, setProbe] = useState<OllamaProbe | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const check = (): void => {
    if (typeof bridge?.agentOllama !== 'function') {
      setProbe({ state: 'absent', baseUrl: DEFAULT_BASE_URL.local, sentence: 'This window cannot ask the local machine for Ollama.' });
      return;
    }
    setBusy(true);
    setNote(null);
    void bridge
      .agentOllama()
      .then((answer) => setProbe(answer))
      .catch((error: unknown) => setNote(refusalSentence(error)))
      .finally(() => setBusy(false));
  };

  useEffect(check, [bridge]);

  const use = (model: string): void => {
    if (typeof bridge?.configureAgent !== 'function') return;
    setBusy(true);
    setNote(null);
    void bridge
      .configureAgent({ kind: 'local', model, baseUrl: probe?.baseUrl ?? DEFAULT_BASE_URL.local, localShape: 'ollama' })
      .then(() => {
        setNote(`Kepler will ask ${model} through the Ollama on this machine; no key is involved.`);
        onUse?.(model);
      })
      .catch((error: unknown) => setNote(refusalSentence(error)))
      .finally(() => setBusy(false));
  };

  return (
    <section className="ollama" data-ollama-state={probe?.state ?? 'probing'} aria-label="Ollama on this machine">
      <div className="ollama-head">
        <span className="ollama-title">Ollama on this machine</span>
        <button type="button" className="ollama-check" data-ollama-check="" onClick={check} disabled={busy}>
          {probe === null ? 'Checking…' : 'Check again'}
        </button>
      </div>
      {probe === null ? (
        <p className="ollama-line">Asking 127.0.0.1:11434 for its models…</p>
      ) : probe.state === 'detected' ? (
        <>
          <p className="ollama-line" data-ollama-detected={probe.models.length}>
            {probe.sentence}
          </p>
          <ul className="ollama-models">
            {probe.models.map((model) => (
              <li key={model.name} className="ollama-model" data-ollama-model={model.name}>
                <span className="ollama-model-name">{model.name}</span>
                <span className="ollama-model-size">{model.sizeBytes === null ? '' : `${(model.sizeBytes / 1e9).toFixed(1)} GB`}</span>
                <button type="button" className="ollama-use" data-ollama-use={model.name} onClick={() => use(model.name)} disabled={busy}>
                  Use
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <p className="ollama-line" data-ollama-absent={probe.state}>
            {probe.sentence}
          </p>
          <pre className="ollama-commands" data-ollama-commands="" tabIndex={0}>{`ollama serve\nollama pull llama3.2`}</pre>
        </>
      )}
      {note === null ? null : (
        <p className="ollama-note" data-ollama-note="">
          {note}
        </p>
      )}
    </section>
  );
}
