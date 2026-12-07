import { useEffect, useState, type JSX } from 'react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from './ui/select';
import type { AgentStatus, ProviderKind } from '../../../shared/agent';
import { DEFAULT_BASE_URL, isCloudProvider as hostedProvider, LM_STUDIO_BASE_URL, PRESET_MODEL, PROVIDER_KINDS, PROVIDER_LABELS } from '../../../shared/agent';
import { CLOUD_MODELS_COMING_SOON, COMING_SOON } from '../../../shared/coming-soon';
import { refusalSentence } from '../../../shared/refusal';
import './model-row.css';
import { useSettingValue } from '@renderer/state/appearance';
import { OllamaCard } from './OllamaCard';
import { ServiceMark } from './ServiceMark';
import { ChevronRight } from 'lucide-react';

/** The hosted providers, folded under Cloud: everything that is not the model on this Mac. */
const CLOUD_KINDS = PROVIDER_KINDS.filter((one) => one !== 'local');

/**
 * The one place a model is chosen, inside the one conversation.
 *
 * It is deliberately small: a provider, a model, and a key when the provider needs one. The old
 * agent pane carried a meter, an estimate and a transcript; that transcript was a second
 * conversation, and two of them is how a person ends up not knowing which surface a request belongs
 * in. The operation pane already owns the transcript, so this owns only the setting.
 *
 * The key is never shown, never returned, and never kept in this component after it is saved: the
 * field clears, and the sentence says where it went.
 */
export function ModelRow({ open = false, providers = false }: { open?: boolean; providers?: boolean } = {}): JSX.Element {
  const bridge = typeof window === 'undefined' ? undefined : window.kepler;
  const [status, setStatus] = useState<AgentStatus | null>(null);
  /**
   * The one provider this beta can actually reach, so the picker does not open on a choice that
   * cannot answer. The three hosted kinds stay in the list — a person is told they exist — but they
   * carry `coming soon` and cannot be chosen, because no cloud key ships with this build.
   */
  const [kind, setKind] = useState<ProviderKind>('local');
  const [model, setModel] = useState('');
  const [baseUrl, setBaseUrl] = useState(DEFAULT_BASE_URL.anthropic);
  const [keyDraft, setKeyDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [manualOpen, setManualOpen] = useState(false);

  useEffect(() => {
    if (bridge?.agentStatus === undefined) {
      setNote('Model settings are not available in this window');
      return;
    }
    let live = true;
    void bridge
      .agentStatus()
      .then((next) => {
        if (!live) return;
        setStatus(next);
        if (next.provider !== null) {
          setKind(next.provider.kind);
          setModel(next.provider.model);
          setBaseUrl(next.provider.baseUrl);
        }
      })
      .catch((reason: unknown) => {
        if (live) setNote(refusalSentence(reason));
      });
    return () => {
      live = false;
    };
  }, [bridge]);

  /**
   * K31 (M5): a hosted provider is usable with the person's own key once Privacy › Allow cloud calls
   * is on; until then it is listed as coming soon, as the owner asked for this beta.
   */
  const allowCloud = useSettingValue('privacy.cloud') === 'true';
  const isCloudProvider = (one: ProviderKind): boolean => hostedProvider(one) && !allowCloud;
  /** LM Studio is the local provider speaking the OpenAI shape on its own port. */
  const [lmStudio, setLmStudio] = useState(false);

  const choose = (next: ProviderKind, studio = false): void => {
    setKind(next);
    setLmStudio(studio);
    setBaseUrl(studio ? LM_STUDIO_BASE_URL : DEFAULT_BASE_URL[next]);
    setModel(PRESET_MODEL[next] ?? '');
    setNote(null);
  };

  const refreshStatus = (): void => {
    void bridge?.agentStatus?.().then((next) => setStatus(next)).catch(() => undefined);
  };

  const save = (): void => {
    if (bridge?.configureAgent === undefined) return;
    setBusy(true);
    setNote(null);
    void bridge
      .configureAgent({
        kind,
        model: model.trim(),
        baseUrl,
        ...(kind === 'local' ? { localShape: lmStudio ? ('openai' as const) : ('ollama' as const) } : {}),
      })
      .then((next) => {
        setStatus(next);
        setKeyDraft('');
      })
      .catch((reason: unknown) => setNote(refusalSentence(reason)))
      .finally(() => setBusy(false));
  };

  const saveKey = (): void => {
    if (bridge?.saveAgentKey === undefined) return;
    setBusy(true);
    setNote(null);
    void bridge
      .saveAgentKey({ kind: keyKind, key: keyDraft })
      .then((next) => {
        setStatus(next);
        setKeyDraft('');
      })
      .catch((reason: unknown) => setNote(refusalSentence(reason)))
      .finally(() => setBusy(false));
  };

  const configured = status?.provider !== null && status?.provider !== undefined;
  /** The saved provider, not the select: a key is stored for what is configured, not for what is being chosen. */
  const keyKind = status?.provider?.kind ?? kind;
  const summary = status === null
    ? 'reading'
    : status.state === 'ready' && status.provider !== null
      ? `${PROVIDER_LABELS[status.provider.kind]} · ${status.provider.model}${isCloudProvider(status.provider.kind) ? ` — ${COMING_SOON}` : ''}`
      : 'not configured';

  const manualForm = (
      <form
        className="model-row-form"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        {/* T3 Code's select: a real dropdown, the coming-soon providers listed and disabled. */}
        <Select value={kind} onValueChange={(next) => { if (typeof next === 'string') choose(next as ProviderKind); }}>
          <SelectTrigger size="sm" aria-label="Provider" className="min-w-44">
            <SelectValue>{PROVIDER_LABELS[kind]}</SelectValue>
          </SelectTrigger>
          <SelectPopup alignItemWithTrigger={false}>
            {PROVIDER_KINDS.map((one) => (
              <SelectItem key={one} value={one} disabled={isCloudProvider(one)}>
                {isCloudProvider(one) ? `${PROVIDER_LABELS[one]} · ${COMING_SOON}` : PROVIDER_LABELS[one]}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
        <Input
          aria-label="Model"
          value={model}
          onChange={(event) => setModel(event.target.value)}
          placeholder={PRESET_MODEL[kind] ?? (kind === 'local' ? 'qwen2.5-coder:1.5b' : 'the model’s name')}
          spellCheck={false}
          autoComplete="off"
        />
        <Button type="submit" size="sm" disabled={busy || model.trim() === '' || isCloudProvider(kind)} data-model-action="save">
          Save
        </Button>
      </form>
  );

  return (
    <details className="model-row" open={open} data-model-row data-model-state={status?.state ?? 'reading'}>
      <summary className="model-row-summary">
        <span className="model-row-label">Model</span>
        <span className="model-row-value" data-model-value>{summary}</span>
      </summary>
      <p className="model-row-sentence" data-model-sentence>
        {status === null ? 'reading this machine’s model settings' : status.sentence}
      </p>
      {/*
        The providers as a list, after OpenWork's AI Providers page (MIT): a tile, the name with a
        status dot, the id, and one action. The status comes from this machine's own agent status;
        a hosted provider this beta cannot reach says so and offers nothing to press.
      */}
      {providers ? (
        <>
          {/* 7 Dec 2026: what already works on this Mac first; the cloud, still coming, folded below. */}
          <p className="provider-group-label">On this Mac</p>
          <OllamaCard onUse={refreshStatus} active={status?.provider?.kind === 'local' && status.provider.localShape !== 'openai' ? status.provider.model : null} />
          <ul className="provider-list" data-provider-list>
            <li className="provider-row" data-provider="lmstudio" data-provider-tone={status?.provider?.kind === 'local' && status.provider.localShape === 'openai' ? 'pass' : 'off'}>
              <ServiceMark id="lmstudio" />
              <span className="provider-text">
                <span className="provider-name">
                  LM Studio
                  <span className="provider-status">
                    <span className="provider-dot" />
                    {status?.provider?.kind === 'local' && status.provider.localShape === 'openai' ? 'In use' : 'On this machine'}
                  </span>
                </span>
                <span className="provider-id" data-mono="code">
                  {LM_STUDIO_BASE_URL}
                </span>
              </span>
              <Button variant="ghost" size="sm" type="button" data-provider-use="lmstudio" onClick={() => { choose('local', true); setManualOpen(true); }}>
                Use
              </Button>
            </li>
          </ul>
          <details className="provider-fold" data-provider-cloud>
            <summary className="provider-fold-summary">
              <span className="provider-fold-marks" aria-hidden="true">
                {CLOUD_KINDS.map((one) => (
                  <ServiceMark key={one} id={one} />
                ))}
              </span>
              <span className="provider-fold-text">
                <span className="provider-fold-title">Cloud providers</span>
                <span className="provider-fold-line">{allowCloud ? 'Use your own key' : 'Coming soon · or turn on Allow cloud calls in Privacy'}</span>
              </span>
              <ChevronRight className="provider-fold-chevron" size={14} strokeWidth={1.75} aria-hidden="true" />
            </summary>
            <ul className="provider-list">
              {CLOUD_KINDS.map((one) => {
                const active = status?.provider?.kind === one;
                const tone = isCloudProvider(one) ? 'off' : active && status?.state === 'ready' ? 'pass' : active && (status?.state === 'no-key' || status?.state === 'unreachable') ? 'warn' : 'off';
                const word = isCloudProvider(one)
                  ? 'Coming soon'
                  : !active
                    ? 'Not set up'
                    : status?.state === 'ready'
                      ? 'Ready to use'
                      : status?.state === 'no-key'
                        ? 'Needs a key'
                        : status?.state === 'unreachable'
                          ? 'Not reachable'
                          : 'Not set up';
                return (
                  <li key={one} className="provider-row" data-provider={one} data-provider-tone={tone}>
                    <ServiceMark id={one} />
                    <span className="provider-text">
                      <span className="provider-name">
                        {PROVIDER_LABELS[one]}
                        <span className="provider-status">
                          <span className="provider-dot" />
                          {word}
                        </span>
                      </span>
                      <span className="provider-id" data-mono="code">
                        {one}
                        {active && status?.provider?.model ? ` · ${status.provider.model}` : ''}
                      </span>
                    </span>
                    {isCloudProvider(one) ? null : (
                      <Button variant="ghost" size="sm" type="button" data-provider-use={one} onClick={() => { choose(one); setManualOpen(true); }}>
                        {active ? 'Edit' : 'Use'}
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          </details>
        </>
      ) : null}
      {/* B4: the local server answers for itself, so a person does not have to retype its URL. */}
      {providers ? null : <OllamaCard onUse={refreshStatus} />}
      {providers ? null : manualForm}
      {providers ? (
        <details className="provider-fold provider-manual" open={manualOpen} onToggle={(event) => setManualOpen(event.currentTarget.open)} data-provider-manual>
          <summary className="provider-fold-summary">
            <span className="provider-fold-text">
              <span className="provider-fold-title">Set up by hand</span>
              <span className="provider-fold-line">Pick a provider, name a model, save</span>
            </span>
            <ChevronRight className="provider-fold-chevron" size={14} strokeWidth={1.75} aria-hidden="true" />
          </summary>
          {manualForm}
        </details>
      ) : null}
      {isCloudProvider(kind) || (status?.provider != null && isCloudProvider(status.provider.kind)) ? (
        <p className="model-row-coming-soon" role="status" data-model-coming-soon>
          {CLOUD_MODELS_COMING_SOON}
          {' · turn on Allow cloud calls in Privacy to use your own key'}
        </p>
      ) : null}
      {configured && status?.state === 'no-key' && !isCloudProvider(kind) ? (
        <form
          className="model-row-form"
          onSubmit={(event) => {
            event.preventDefault();
            saveKey();
          }}
        >
          <input
            type="password"
            aria-label={`Key for ${keyKind}`}
            value={keyDraft}
            onChange={(event) => setKeyDraft(event.target.value)}
            placeholder="Paste key"
            autoComplete="off"
            spellCheck={false}
          />
          <button type="submit" disabled={busy || keyDraft.trim() === ''} data-model-action="key">
            Save key
          </button>
        </form>
      ) : null}
      {note === null ? null : (
        <p className="model-row-note" role="status">
          {note}
        </p>
      )}
    </details>
  );
}
