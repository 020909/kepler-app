import { useEffect, useRef, useState, type JSX } from 'react';
import type {
  AgentMessage,
  AgentStatus,
  AgentTurnResult,
  LocalShape,
  Price,
  ProviderKind,
} from '../../../shared/agent.ts';
import {
  DEFAULT_BASE_URL,
  PRESET_MODEL,
  PROVIDER_KINDS,
  PROVIDER_LABELS,
  describeMeter,
  describeMoney,
  estimateCost,
  estimateRequestTokens,
  formatCount,
  formatMicros,
  keyFromEnvironment,
} from '../../../shared/agent.ts';
import { useKeplerStore } from '@renderer/state/store';
import { SURFACE_STATES, agentStateOf, stateAttributes } from '@renderer/design/states';
import './agent.css';

/**
 * The agent pane. The sentence, the meter, and one turn at a time.
 *
 * This surface exists in every state the machine can be in, and in the state this machine is actually
 * in — no provider, or a provider with no key — it is the only thing that changed: the statement at the
 * top says exactly what to add and where, and every other station behaves as it did. That property is a
 * test (`tests/agent-pane.test.tsx`), not a hope: adding a key must change this pane and nothing else.
 *
 * Two things it refuses to do. It never shows a key, or any part of one — the field clears on save and
 * the status says only whether one exists and where it came from. And it never pretends a turn is free:
 * with no rate recorded for the model, the estimate and the meter both read `cost unknown`, because a
 * zero would be a claim about somebody's money.
 */

interface Turn {
  readonly id: string;
  readonly prompt: string;
  readonly answer: string;
  /** The sentence a refusal carries, when the turn did not produce an answer. */
  readonly refusal: string | null;
  readonly cost: string | null;
  readonly usage: string | null;
}

const NO_TURNS: readonly Turn[] = [];

interface Draft {
  readonly kind: ProviderKind;
  readonly model: string;
  readonly baseUrl: string;
  readonly localShape: LocalShape;
  readonly inputPrice: string;
  readonly outputPrice: string;
}

const EMPTY_DRAFT: Draft = {
  kind: 'anthropic',
  model: '',
  baseUrl: DEFAULT_BASE_URL.anthropic,
  localShape: 'ollama',
  inputPrice: '',
  outputPrice: '',
};

const KIND_LABELS: Readonly<Record<ProviderKind, string>> = PROVIDER_LABELS;

/**
 * The model each provider's own documentation names first, as a placeholder and nothing more.
 *
 * A placeholder is not a default: saving still needs a typed model, because a build that quietly
 * chose a model for a person would be choosing what their tokens buy.
 */
const MODEL_PLACEHOLDER: Readonly<Record<ProviderKind, string>> = {
  anthropic: 'claude-sonnet-5-5',
  openai: 'gpt-6-luna',
  nim: 'a tool-calling model from this account’s catalogue',
  local: 'qwen2.5-coder:1.5b',
};

const STATE_LABELS: Readonly<Record<AgentStatus['state'], string>> = {
  unconfigured: 'no model configured',
  'no-key': 'no key',
  ready: 'ready',
  unreachable: 'unreachable',
};

function draftOf(status: AgentStatus | null): Draft {
  if (status?.provider == null) return EMPTY_DRAFT;
  const { kind, model, baseUrl, localShape, price } = status.provider;
  return {
    kind,
    model,
    baseUrl,
    localShape: localShape ?? 'ollama',
    inputPrice: price === undefined ? '' : String(price.inputPerMTok),
    outputPrice: price === undefined ? '' : String(price.outputPerMTok),
  };
}

function priceOf(draft: Draft): Price | undefined {
  const input = Number(draft.inputPrice);
  const output = Number(draft.outputPrice);
  if (draft.inputPrice.trim() === '' || draft.outputPrice.trim() === '' || !Number.isFinite(input) || !Number.isFinite(output)) {
    return undefined;
  }
  return { inputPerMTok: input, outputPerMTok: output };
}

function historyOf(turns: readonly Turn[]): readonly AgentMessage[] {
  const messages: AgentMessage[] = [];
  for (const turn of turns) {
    messages.push({ role: 'user', content: turn.prompt });
    if (turn.answer !== '') messages.push({ role: 'assistant', content: turn.answer });
  }
  return messages;
}

export function AgentPane(): JSX.Element {
  const open = useKeplerStore((state) => state.agentOpen);
  const setOpen = useKeplerStore((state) => state.setAgentOpen);
  const [status, setStatus] = useState<AgentStatus | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [keyDraft, setKeyDraft] = useState('');
  const [turns, setTurns] = useState<readonly Turn[]>(NO_TURNS);
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  /** The turn currently streaming, held in a ref so the delta listener reads the live value. */
  const streaming = useRef<{ id: string; text: string } | null>(null);

  const bridge = typeof window === 'undefined' ? undefined : window.kepler;

  useEffect(() => {
    if (bridge?.agentStatus === undefined) {
      setNotice('this build exposes no agent channel, so nothing was read');
      return;
    }
    let live = true;
    void bridge
      .agentStatus()
      .then((next) => {
        if (!live) return;
        setStatus(next);
        setDraft(draftOf(next));
      })
      .catch((reason: unknown) => {
        if (live) setNotice(`the agent's status could not be read: ${reason instanceof Error ? reason.message : String(reason)}`);
      });
    return () => {
      live = false;
    };
  }, [bridge]);

  useEffect(() => {
    if (bridge?.onAgentDelta === undefined) return;
    return bridge.onAgentDelta((delta) => {
      const current = streaming.current;
      if (current === null || current.id !== delta.turnId) return;
      current.text += delta.text;
      const text = current.text;
      setTurns((existing) => existing.map((turn) => (turn.id === current.id ? { ...turn, answer: text } : turn)));
    });
  }, [bridge]);

  const refresh = async (next: AgentStatus): Promise<void> => {
    setStatus(next);
    setDraft(draftOf(next));
  };

  const save = (): void => {
    if (bridge?.configureAgent === undefined) return;
    setBusy(true);
    setNotice(null);
    void bridge
      .configureAgent({
        kind: draft.kind,
        model: draft.model,
        baseUrl: draft.baseUrl,
        ...(draft.kind === 'local' ? { localShape: draft.localShape } : {}),
        ...(priceOf(draft) === undefined ? {} : { price: priceOf(draft) as Price }),
      })
      .then((next) => refresh(next))
      .catch((reason: unknown) => setNotice(`the provider was not saved: ${reason instanceof Error ? reason.message : String(reason)}`))
      .finally(() => setBusy(false));
  };

  const saveKey = (): void => {
    if (bridge?.saveAgentKey === undefined || status?.provider == null) return;
    setBusy(true);
    setNotice(null);
    void bridge
      .saveAgentKey({ kind: status.provider.kind, key: keyDraft })
      .then((next) => {
        setKeyDraft('');
        return refresh(next);
      })
      .catch((reason: unknown) => setNotice(`the key was not stored: ${reason instanceof Error ? reason.message : String(reason)}`))
      .finally(() => setBusy(false));
  };

  const forgetKey = (): void => {
    if (bridge?.forgetAgentKey === undefined || status?.provider == null) return;
    setBusy(true);
    void bridge
      .forgetAgentKey(status.provider.kind)
      .then((next) => refresh(next))
      .catch((reason: unknown) => setNotice(`the key was not removed: ${reason instanceof Error ? reason.message : String(reason)}`))
      .finally(() => setBusy(false));
  };

  const send = (): void => {
    if (bridge?.agentTurn === undefined || status?.provider == null || prompt.trim() === '') return;
    const id = `turn-${String(Date.now())}-${String(turns.length)}`;
    const text = prompt;
    setPrompt('');
    setBusy(true);
    setNotice(null);
    setTurns((existing) => [...existing, { id, prompt: text, answer: '', refusal: null, cost: null, usage: null }]);
    streaming.current = { id, text: '' };
    void bridge
      .agentTurn({
        prompt: text,
        history: historyOf(turns),
        turnId: id,
        maxTokens: 1024,
      })
      .then((result: AgentTurnResult) => {
        if (!result.ok) {
          setNotice(result.refusal.sentence);
          setTurns((existing) =>
            existing.map((turn) => (turn.id === id ? { ...turn, refusal: result.refusal.sentence, answer: turn.answer } : turn)),
          );
          return;
        }
        setTurns((existing) =>
          existing.map((turn) =>
            turn.id === id
              ? {
                  ...turn,
                  answer: result.result.text === '' ? turn.answer : result.result.text,
                  cost: describeMoney(result.result.cost),
                  usage: `${formatCount(result.result.usage.inputTokens)} in · ${formatCount(result.result.usage.outputTokens)} out · ${String(result.result.ms)} ms · ${String(result.result.attempts)} ${result.result.attempts === 1 ? 'request' : 'requests'}`,
                }
              : turn,
          ),
        );
      })
      .catch((reason: unknown) => {
        setNotice(`the turn could not be made: ${reason instanceof Error ? reason.message : String(reason)}`);
      })
      .finally(() => {
        streaming.current = null;
        setBusy(false);
        if (bridge.agentStatus !== undefined) {
          void bridge.agentStatus().then((next) => setStatus(next)).catch(() => undefined);
        }
      });
  };

  const estimate =
    status?.provider == null
      ? null
      : (() => {
          const input = estimateRequestTokens([{ role: 'user', content: prompt }]);
          const money = estimateCost(input, 1024, status.provider.price);
          return { input, money };
        })();

  if (!open) {
    return (
      <aside className="agent agent-closed" data-agent-state={status?.state ?? 'reading'}>
        <button type="button" className="agent-open" onClick={() => setOpen(true)} title="Cmd Shift A">
          Agent · {status === null ? 'reading' : STATE_LABELS[status.state]}
        </button>
      </aside>
    );
  }

  const state = agentStateOf(status?.state ?? 'reading', busy, turns.length);

  return (
    <aside className="agent" data-agent-state={status?.state ?? 'reading'} aria-label="Agent" {...stateAttributes(state)}>
      <header className="agent-head">
        <h2 className="agent-title">Agent</h2>
        {state === null ? null : (
          <span className="surface-state" data-agent-state-word={state}>
            {SURFACE_STATES[state].word}
          </span>
        )}
        <span className="agent-state">{status === null ? 'reading' : STATE_LABELS[status.state]}</span>
        <button type="button" className="agent-toggle" onClick={() => setOpen(false)}>
          Hide
        </button>
      </header>

      {/*
        What it can do and what it needs, first, in the same two lines whether or not a model is
        configured: a pane that only ever printed the refusal taught a person what was missing
        without ever saying what the thing was for. The third line is the difference between a
        product that is blocked and one with a second door, and it is a claim about this build
        rather than a promise — the loop beside this pane runs the scene, the scripted controller
        and the statistics on this machine with no model at all.
      */}
      {status === null || status.state === 'ready' ? null : (
        <dl className="agent-facts" data-agent-facts>
          <div className="agent-fact">
            <dt>can</dt>
            <dd>answer a question in short sentences, and say which fact it would need</dd>
          </div>
          <div className="agent-fact">
            <dt>needs</dt>
            <dd>a model: a key for a provider, or one on this machine that needs no account</dd>
          </div>
          <div className="agent-fact">
            <dt>meanwhile</dt>
            <dd>the loop beside this pane runs without one, and its refusal costs no request</dd>
          </div>
        </dl>
      )}

      <p className="agent-sentence" data-agent-sentence>
        {status === null ? 'reading this machine’s agent settings' : status.sentence}
      </p>

      {/*
        The settings are a page a person visits, not the pane's first paragraph: closed, they are one
        line that names what it would add, and open, they are the same fields as before. Nothing is
        behind a mode — the form is in the DOM either way, one keystroke from open.
      */}
      {status !== null && status.state !== 'ready' ? (
        <details className="agent-setup" data-agent-setup>
          <summary className="agent-setup-summary">
            {status.provider === null
              ? 'add a model'
              : keyFromEnvironment(status.provider.kind)
                ? `${KIND_LABELS[status.provider.kind]} has no key on this machine`
                : `paste the key for ${status.provider.kind}`}
          </summary>
          {status.provider === null ? (
            <form
              className="agent-form"
              onSubmit={(event) => {
                event.preventDefault();
                save();
              }}
            >
              <label className="agent-field">
                <span>Provider</span>
                <select
                  value={draft.kind}
                  onChange={(event) => {
                    const kind = event.target.value as ProviderKind;
                    /** A preset brings its own model and address, so the fields are not left empty. */
                    setDraft({ ...draft, kind, baseUrl: DEFAULT_BASE_URL[kind], model: PRESET_MODEL[kind] ?? draft.model });
                  }}
                >
                  {PROVIDER_KINDS.map((kind) => (
                    <option key={kind} value={kind}>
                      {KIND_LABELS[kind]}
                    </option>
                  ))}
                </select>
              </label>
              {draft.kind === 'local' ? (
                <label className="agent-field">
                  <span>Local API</span>
                  <select
                    value={draft.localShape}
                    onChange={(event) => setDraft({ ...draft, localShape: event.target.value as LocalShape })}
                  >
                    <option value="ollama">Ollama (/api/chat)</option>
                    <option value="openai">llama.cpp or vLLM (/v1)</option>
                  </select>
                </label>
              ) : null}
              <label className="agent-field">
                <span>Model</span>
                <input
                  value={draft.model}
                  onChange={(event) => setDraft({ ...draft, model: event.target.value })}
                  placeholder={MODEL_PLACEHOLDER[draft.kind]}
                  spellCheck={false}
                  autoComplete="off"
                />
              </label>
              <label className="agent-field">
                <span>Base URL</span>
                <input
                  value={draft.baseUrl}
                  onChange={(event) => setDraft({ ...draft, baseUrl: event.target.value })}
                  spellCheck={false}
                  autoComplete="off"
                />
              </label>
              {draft.kind === 'local' ? null : (
                <div className="agent-prices">
                  <label className="agent-field">
                    <span>$/Mtok in</span>
                    <input
                      value={draft.inputPrice}
                      onChange={(event) => setDraft({ ...draft, inputPrice: event.target.value })}
                      inputMode="decimal"
                      placeholder="unknown"
                    />
                  </label>
                  <label className="agent-field">
                    <span>$/Mtok out</span>
                    <input
                      value={draft.outputPrice}
                      onChange={(event) => setDraft({ ...draft, outputPrice: event.target.value })}
                      inputMode="decimal"
                      placeholder="unknown"
                    />
                  </label>
                </div>
              )}
              <button type="submit" className="agent-save" disabled={busy || draft.model.trim() === ''}>
                Save provider
              </button>
            </form>
          ) : null}

          {/*
            A provider whose key comes from the environment gets no field: there is nowhere to type a
            secret this machine already carries, and a field would invite a second copy of it.
          */}
          {status.state === 'no-key' && status.provider !== null && keyFromEnvironment(status.provider.kind) ? (
            <p className="agent-sentence" data-agent-env-key>
              {status.sentence}
            </p>
          ) : null}

          {status.state === 'no-key' && (status.provider === null || !keyFromEnvironment(status.provider.kind)) ? (
            <form
              className="agent-form agent-key"
              onSubmit={(event) => {
                event.preventDefault();
                saveKey();
              }}
            >
              <label className="agent-field">
                <span>Key for {status.provider?.kind}</span>
                <input
                  type="password"
                  value={keyDraft}
                  onChange={(event) => setKeyDraft(event.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="paste it here; it is never shown again"
                />
              </label>
              <button type="submit" className="agent-save" disabled={busy || keyDraft.trim() === ''}>
                Save key
              </button>
              <button type="button" className="agent-link" onClick={() => setDraft({ ...draft, kind: 'local', baseUrl: DEFAULT_BASE_URL.local })}>
                Use a model on this machine instead
              </button>
            </form>
          ) : null}
        </details>
      ) : null}

      {status?.state === 'ready' ? (
        <>
          <div className="agent-meter" data-agent-meter>
            <span className="agent-meter-line">{describeMeter(status.meter)}</span>
            {status.key.present ? (
              <button type="button" className="agent-link" onClick={forgetKey} disabled={busy}>
                Forget key
              </button>
            ) : null}
          </div>
          <form
            className="agent-compose"
            onSubmit={(event) => {
              event.preventDefault();
              send();
            }}
          >
            <textarea
              className="agent-prompt"
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  send();
                }
              }}
              placeholder="ask about the folder that is open"
              rows={2}
            />
            {estimate === null ? null : (
              <p className="agent-estimate">
                {`about ${formatCount(estimate.input)} tokens in · up to 1,024 out · ${
                  estimate.money.state === 'known' ? `about ${formatMicros(estimate.money.micros ?? 0)}` : 'cost unknown: no rate is recorded for this model'
                }`}
              </p>
            )}
            <button type="submit" className="agent-send" disabled={busy || prompt.trim() === ''}>
              {busy ? 'Sending' : 'Send'}
            </button>
          </form>
        </>
      ) : null}

      {notice === null ? null : (
        <p className="agent-notice" data-agent-refusal>
          {notice}
        </p>
      )}

      {turns.length === 0 ? null : (
        <ol className="agent-turns">
          {turns.map((turn) => (
            <li key={turn.id} className="agent-turn" data-agent-turn>
              <p className="agent-ask">{turn.prompt}</p>
              {turn.answer === '' ? null : <p className="agent-answer">{turn.answer}</p>}
              {turn.refusal === null ? null : <p className="agent-refusal">{turn.refusal}</p>}
              {turn.cost === null ? null : (
                <p className="agent-cost">{`${turn.cost} · ${turn.usage ?? ''}`}</p>
              )}
            </li>
          ))}
        </ol>
      )}
      {status === null ? null : <p className="agent-store">{status.storage}</p>}
      {status?.provider == null ? null : (
        <button
          type="button"
          className="agent-link"
          onClick={() => {
            void bridge?.clearAgentProvider?.().then(refresh).catch(() => undefined);
          }}
        >
          Remove this provider
        </button>
      )}
    </aside>
  );
}
