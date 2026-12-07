import { useEffect, useState, type JSX } from 'react';
import { ArrowRight, Settings2 } from 'lucide-react';
import type { OllamaProbe } from '../../../main/agent/ollama.ts';
import { DEFAULT_BASE_URL } from '../../../shared/agent';
import { refusalSentence } from '../../../shared/refusal';
import { BrandIcon } from './BrandIcon';
import { ServiceMark } from './ServiceMark';

/**
 * The one answer Home gives when a question is asked with no model connected.
 *
 * It asks the Ollama on this Mac what it has first: when it answers, one press picks its first model
 * and the question is asked again. When nothing answers, it offers the two other ways (Settings, or
 * installing Ollama). It never prints a scripted reply as if a model had written it.
 */
export function ModelSetupCard({ onReady, onPick, onFail }: { readonly onReady: () => void; readonly onPick?: () => void; readonly onFail?: () => void }): JSX.Element {
  const bridge = typeof window === 'undefined' ? undefined : window.kepler;
  const [probe, setProbe] = useState<OllamaProbe | null>(null);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [line, setLine] = useState<string | null>(null);

  useEffect(() => {
    if (typeof bridge?.agentOllama !== 'function') {
      setProbe({ state: 'absent', baseUrl: DEFAULT_BASE_URL.local, sentence: '' });
      return;
    }
    let live = true;
    void bridge
      .agentOllama()
      .then((answer) => {
        if (live) setProbe(answer);
      })
      .catch(() => {
        if (live) setProbe({ state: 'absent', baseUrl: DEFAULT_BASE_URL.local, sentence: '' });
      });
    return () => {
      live = false;
    };
  }, [bridge]);

  const models = probe !== null && probe.state === 'detected' ? probe.models : [];
  const first = models[0]?.name ?? null;

  const use = (model: string): void => {
    if (typeof bridge?.configureAgent !== 'function') return;
    setBusy(true);
    setPicked(model);
    setLine(null);
    onPick?.();
    void bridge
      .configureAgent({ kind: 'local', model, baseUrl: probe?.baseUrl ?? DEFAULT_BASE_URL.local, localShape: 'ollama' })
      .then(() => onReady())
      .catch((error: unknown) => {
        setLine(refusalSentence(error));
        setPicked(null);
        onFail?.();
      })
      .finally(() => setBusy(false));
  };

  const openModels = (): void => {
    window.dispatchEvent(new CustomEvent('kepler:open-settings', { detail: { section: 'settings-model' } }));
  };

  return (
    <div className="model-setup" data-model-setup={probe === null ? 'probing' : first === null ? 'none' : 'ollama'} role="status">
      <div className="model-setup-head">
        <ServiceMark id="ollama" />
        <div>
          <p className="model-setup-title">{first === null ? 'Connect a model to chat' : 'Ollama is running on this Mac'}</p>
          <p className="model-setup-line">
            {probe === null
              ? 'Looking for a model on this Mac…'
              : first === null
                ? 'Kepler talks to a model you choose. Nothing is sent anywhere until you pick one.'
                : `${String(models.length)} model${models.length === 1 ? '' : 's'} ready. Pick one and your question is asked again.`}
          </p>
        </div>
      </div>
      <div className="model-setup-actions">
        {models.slice(0, 3).map((model, index) => (
          <button
            key={model.name}
            type="button"
            className="model-setup-pill"
            data-primary={index === 0 ? 'true' : 'false'}
            data-model-setup-use={model.name}
            disabled={busy}
            onClick={() => use(model.name)}
          >
            {picked === model.name ? <span className="model-setup-spin" aria-hidden="true" /> : <BrandIcon brand="ollama" size={14} />}
            {picked === model.name ? `Starting ${model.name}…` : `Use ${model.name}`}
          </button>
        ))}
        {probe !== null && first === null ? (
          <button type="button" className="model-setup-pill" data-primary="true" onClick={() => window.open('https://ollama.com/download', '_blank', 'noopener')}>
            <BrandIcon brand="ollama" size={14} />
            Get Ollama, free
            <ArrowRight size={13} strokeWidth={1.75} aria-hidden="true" />
          </button>
        ) : null}
        <button type="button" className="model-setup-pill" data-model-setup-settings onClick={openModels}>
          <Settings2 size={14} strokeWidth={1.6} aria-hidden="true" />
          {first === null ? 'Other providers' : 'Choose in Settings'}
        </button>
      </div>
      {line === null ? null : <p className="model-setup-line">{line}</p>}
    </div>
  );
}
