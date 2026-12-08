import { useEffect, useState, type JSX } from 'react';
import { Menu as MenuPrimitive } from '@base-ui/react/menu';
import { Check, ChevronRight, ChevronUp, Settings2 } from 'lucide-react';
import type { OllamaProbe } from '../../../main/agent/ollama.ts';
import { DEFAULT_BASE_URL } from '../../../shared/agent';
import { refusalSentence } from '../../../shared/refusal';
import { Menu, MenuPopup } from './ui/menu';

/**
 * The composer's model pill, rebuilt from Antigravity's own (`model-selector-trigger`, read live over
 * DevTools on 7 Dec 2026): a Base UI menu that opens above the pill, start-aligned; a "Model" label;
 * 24 px rows with the tag dimmed beside the name and a check on the one in use; a hairline; one row
 * out to Settings. A press on a model switches to it there and then. The list is the Ollama on this
 * Mac, read each time the menu opens; a model from elsewhere (a cloud key) is listed first.
 */

/** `qwen2.5-coder:7b` → name `qwen2.5-coder`, tag `7b`, drawn as Antigravity draws "Hydrogen High". */
function split(model: string): { readonly name: string; readonly tag: string | null } {
  const at = model.lastIndexOf(':');
  if (at <= 0 || at === model.length - 1) return { name: model, tag: null };
  return { name: model.slice(0, at), tag: model.slice(at + 1) };
}

function ModelName({ model }: { readonly model: string }): JSX.Element {
  const { name, tag } = split(model);
  return (
    <span className="model-pick-label-text">
      <span className="model-pick-name">{name}</span>
      {tag === null ? null : <span className="model-pick-tag">{tag}</span>}
    </span>
  );
}

export function ModelQuickPicker({ current, onChanged }: { readonly current: string | null; readonly onChanged: (model: string) => void }): JSX.Element {
  const bridge = typeof window === 'undefined' ? undefined : window.kepler;
  const [open, setOpen] = useState(false);
  const [probe, setProbe] = useState<OllamaProbe | null>(null);
  const [line, setLine] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    setLine(null);
    if (typeof bridge?.agentOllama !== 'function') {
      setProbe({ state: 'absent', baseUrl: DEFAULT_BASE_URL.local, sentence: '' });
      return undefined;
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
  }, [open, bridge]);

  const local = probe !== null && probe.state === 'detected' ? probe.models.map((model) => model.name) : [];
  const models = current !== null && !local.includes(current) ? [current, ...local] : local;

  const choose = (model: string): void => {
    if (model === current || typeof bridge?.configureAgent !== 'function') return;
    // The pill names the new model at once; a refusal puts the old one back and says why.
    const before = current;
    onChanged(model);
    void bridge
      .configureAgent({ kind: 'local', model, baseUrl: probe?.baseUrl ?? DEFAULT_BASE_URL.local, localShape: 'ollama' })
      .catch((error: unknown) => {
        if (before !== null) onChanged(before);
        setLine(refusalSentence(error));
        setOpen(true);
      });
  };

  const settings = (): void => {
    window.dispatchEvent(new CustomEvent('kepler:open-settings', { detail: { section: 'settings-model' } }));
  };

  return (
    <Menu open={open} onOpenChange={setOpen}>
      <MenuPrimitive.Trigger className="loop-model-pill" data-loop-model aria-label={`Select model, current: ${current ?? 'none'}`}>
        <span className="loop-model-pill-text">{current === null ? 'No model' : <ModelName model={current} />}</span>
        <ChevronUp size={14} strokeWidth={1.75} aria-hidden="true" />
      </MenuPrimitive.Trigger>
      <MenuPopup side="top" align="start" sideOffset={6} width="content" className="model-pick" data-model-pick>
        <div className="model-pick-panel">
          <div className="model-pick-head">Model</div>
          {probe === null && models.length === 0 ? (
            <div className="model-pick-note">Looking for models…</div>
          ) : models.length === 0 ? (
            <div className="model-pick-note">No models on this Mac yet.</div>
          ) : (
            <div className="model-pick-list">
              {models.map((model) => (
                <MenuPrimitive.Item
                  key={model}
                  className="model-pick-item"
                  data-on={model === current ? 'yes' : 'no'}
                  data-model-pick-item={model}
                  onClick={() => choose(model)}
                >
                  <ModelName model={model} />
                  {model === current ? <Check className="model-pick-check" size={14} strokeWidth={2} aria-hidden="true" /> : null}
                </MenuPrimitive.Item>
              ))}
            </div>
          )}
          {line === null ? null : (
            <div className="model-pick-note" role="alert">
              {line}
            </div>
          )}
        </div>
        <div className="model-pick-sep" role="separator" />
        <MenuPrimitive.Item className="model-pick-item model-pick-foot" onClick={settings} data-model-pick-settings>
          <span className="model-pick-label-text">
            <Settings2 size={16} strokeWidth={1.6} aria-hidden="true" />
            <span className="model-pick-foot-text">Manage models</span>
          </span>
          <ChevronRight className="model-pick-check" size={14} strokeWidth={1.75} aria-hidden="true" />
        </MenuPrimitive.Item>
      </MenuPopup>
    </Menu>
  );
}
