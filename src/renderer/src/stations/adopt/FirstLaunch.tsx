import { useEffect, useMemo, useState, type JSX } from 'react';
import { useAccount } from '@renderer/state/account';
import { SignInPanel } from '@renderer/components/AccountSettings';
import { KeplerMark } from '@renderer/components/KeplerMark';
import { BrandIcon } from '@renderer/components/BrandIcon';
import { Activity, Box, Database, Folder, GitBranch, Keyboard, SquareTerminal } from 'lucide-react';
import { readStacks, saveStacks, STACKS, stacksFromScan, type StackId } from '@renderer/design/stacks';
import { useSettingValue, writeSettingValue } from '@renderer/state/appearance';
import {
  STAYS_LOCAL,
  foundNothing,
  progressLine,
  progressShare,
  summaryLine,
  visibleRows,
  type AdoptionReport,
  type SourceProgress,
} from '../../../../shared/adoption';

export interface FirstLaunchProps {
  /** The finished scan, or null while it is still reading. */
  readonly report: AdoptionReport | null;
  readonly progress: readonly SourceProgress[];
  /** Removed rows, by id. The inference goes with the row. */
  readonly deleted?: readonly string[];
  readonly onRemove?: (id: string) => void;
  /** Onto the brief, once the person has seen what was found. */
  readonly onDone?: () => void;
  /** The picker, offered when a scan finds nothing at all. */
  readonly onOpenFolder?: () => void;
  /** Opens a folder the scan found and the product can read, which is the first useful screen. */
  readonly onOpenDataset?: (root: string) => void;
  /** M6: the bundled PushT sample, one click from a fresh install to a populated Data station. */
  readonly onOpenSample?: () => void;
}

/**
 * The adoption scan, as a first launch sees it.
 *
 * Not a wizard, and not a modal: a forty pixel line across an otherwise empty window while
 * the machine is read, then the things that were found, each one deletable. The line names
 * the source it is on and how much it has read — `reading shell history · 4,102 lines` —
 * because a scan that says nothing while it runs is indistinguishable from one that hung.
 *
 * Everything the scan infers is on the screen before anything uses it, and removing a row
 * removes the inference rather than hiding a line. That is the whole point of showing it:
 * this is the engineer's own work, on their disk, and the product's first act is to hand
 * it back to them with their name not on it.
 *
 * A scan that found nothing says so and offers the picker. An empty reconstruction would
 * look exactly like a project with no history, and those are different facts.
 */
export function FirstLaunch({
  report,
  progress,
  deleted = [],
  onRemove,
  onDone,
  onOpenFolder,
  onOpenDataset,
  onOpenSample,
}: FirstLaunchProps): JSX.Element {
  const [removed, setRemoved] = useState<readonly string[]>(deleted);
  const rows = useMemo(() => (report === null ? [] : visibleRows(report, removed)), [report, removed]);
  const share = progressShare(progress);
  const empty = report === null ? false : foundNothing(report, removed);
  /** Whether a row already carries the one useful action, so the footer does not repeat it. */
  const openable = rows.some((row) => row.openRoot !== undefined);

  /**
   * Launch plan: what this person works with, ticked from what the scan found until they change it.
   * Home's examples follow the answer; nothing is hidden.
   */
  const [stacks, setStacks] = useState<readonly StackId[]>(() => readStacks(globalThis.localStorage) ?? []);
  const [touched, setTouched] = useState(() => readStacks(globalThis.localStorage) !== null);
  useEffect(() => {
    if (touched || report === null) return;
    const found = stacksFromScan(rows.map((row) => row.source), rows.map((row) => `${row.label} ${row.detail}`));
    setStacks(found);
    saveStacks(globalThis.localStorage, found);
  }, [touched, report, rows]);
  /** What the scan saw, shown on its pill as "found" whatever the person ticks. */
  const seen = useMemo(
    () => (report === null ? [] : stacksFromScan(rows.map((row) => row.source), rows.map((row) => `${row.label} ${row.detail}`))),
    [report, rows],
  );
  const toggleStack = (id: StackId): void => {
    setTouched(true);
    setStacks((current) => {
      const next = current.includes(id) ? current.filter((one) => one !== id) : [...current, id];
      saveStacks(globalThis.localStorage, next);
      return next;
    });
  };

  /**
   * Step one is the account, shown only where the window can sign in and nobody has answered yet
   * (signed in, or chose to stay local). Step two is the stack and what is on this Mac.
   */
  const canSignIn = typeof window !== 'undefined' && typeof window.kepler?.accountStatus === 'function';
  const account = useAccount((state) => state.account);
  const refreshAccount = useAccount((state) => state.refresh);
  useEffect(() => {
    if (canSignIn) void refreshAccount();
  }, [canSignIn, refreshAccount]);
  const [step, setStep] = useState<'account' | 'stack'>('account');
  const showAccount = canSignIn && step === 'account' && (account === null || account.state === 'signed-out');
  const ollama = useOllamaModels();
  const storedName = useSettingValue('appearance.name');

  const remove = (id: string): void => {
    setRemoved((current) => (current.includes(id) ? current : [...current, id]));
    onRemove?.(id);
  };

  if (showAccount) {
    return (
      <section className="adopt adopt-welcome" data-adopt="account" aria-label="Welcome">
        <div className="adopt-welcome-card">
          <KeplerMark size={40} title="" className="adopt-welcome-mark" />
          <h1 className="adopt-welcome-title">Welcome to Kepler</h1>
          <p className="adopt-welcome-sub">The workbench for physical AI, by Kyros Labs.</p>
          {account === null ? <p className="adopt-welcome-sub">Checking this Mac…</p> : <SignInPanel onDone={() => setStep('stack')} />}
        </div>
        <StepDots step={0} />
      </section>
    );
  }

  return (
    <section className="adopt" data-adopt={report === null ? 'reading' : empty ? 'empty' : 'found'} aria-label="Adoption">
      <header className="adopt-head adopt-card">
        <div className="adopt-brand">
          <KeplerMark size={20} small title="" />
          <span className="adopt-wordmark">Kepler</span>
          {account?.state === 'signed-in' ? <span className="adopt-signed">{account.user.email ?? account.user.name}</span> : null}
        </div>
        <h1 className="adopt-title">What do you work with?</h1>
        <p className="adopt-intro">Tick any. Home&apos;s examples follow your answer, and you can change it in Settings.</p>
        <div className="adopt-stacks" role="group" aria-label="What do you work with?" data-adopt-stacks={stacks.join(',')}>
          <div className="adopt-stack-chips">
            {STACKS.map((stack) => (
              <button
                key={stack.id}
                type="button"
                className="adopt-stack"
                aria-pressed={stacks.includes(stack.id)}
                data-adopt-stack={stack.id}
                data-seen={seen.includes(stack.id) ? 'yes' : undefined}
                title={seen.includes(stack.id) ? `${stack.hint} Kepler found this on this Mac.` : stack.hint}
                onClick={() => toggleStack(stack.id)}
              >
                {stack.label}
                {seen.includes(stack.id) ? <span className="adopt-stack-seen">found</span> : null}
              </button>
            ))}
          </div>
        </div>
        {/* Antigravity greets by name; the first launch is where Kepler asks for it (optional). */}
        <label className="adopt-name">
          <span className="adopt-name-label">What should Kepler call you?</span>
          <input
            className="adopt-name-input"
            data-adopt-name
            placeholder="Your first name"
            autoComplete="given-name"
            defaultValue={storedName}
            onBlur={(event) => writeSettingValue('appearance.name', event.currentTarget.value.trim())}
            onKeyDown={(event) => {
              if (event.key === 'Enter') writeSettingValue('appearance.name', event.currentTarget.value.trim());
            }}
          />
        </label>
      </header>

      <section className="adopt-card adopt-found" aria-label="Found on this Mac">
      {ollama === null || ollama.length === 0 ? null : (
        <p className="adopt-ollama" data-adopt-ollama={ollama.length}>
          <BrandIcon brand="ollama" size={14} />
          {`Ollama is running with ${String(ollama.length)} model${ollama.length === 1 ? '' : 's'}. The agent can use ${ollama.length === 1 ? 'it' : 'them'} from Home.`}
        </p>
      )}

      <h2 className="adopt-found-title" data-adopt-found>
        {report === null ? 'Reading this Mac' : empty ? 'Nothing found on this Mac' : 'Found on this Mac'}
      </h2>

      <div className="adopt-line">
        <div
          className="adopt-bar"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(share * 100)}
          data-share={Math.round(share * 100)}
        >
          <div className="adopt-bar-fill" style={{ transform: `scaleX(${share})` }} />
        </div>
        <p className="adopt-source" data-progress>
          {report === null || empty ? progressLine(progress) : summaryLine(rows)}
        </p>
      </div>

      {report === null ? null : empty ? (
        <div className="adopt-empty" data-empty>
          <p className="adopt-empty-line">No datasets or runs were found here.</p>
        </div>
      ) : (
        <ul className="adopt-rows">
          {rows.map((row) => (
            <li className="adopt-row" key={row.id} data-source={row.source}>
              <span className="adopt-row-icon" aria-hidden="true">
                <SourceIcon source={row.source} label={row.label} />
              </span>
              {/* Beta: one line per find; where it is and what Kepler makes of it are on hover. */}
              <p className="adopt-row-label" title={`${row.detail}\n${row.inference}`}>{row.label}</p>
              <p className="adopt-row-detail mono k-visually-hidden">{row.detail}</p>
              <p className="adopt-row-inference k-visually-hidden">{row.inference}</p>
              <div className="adopt-row-acts">
                {row.openRoot === undefined || onOpenDataset === undefined ? null : (
                  <button
                    type="button"
                    className="adopt-row-open"
                    data-open={row.openRoot}
                    onClick={() => onOpenDataset(row.openRoot!)}
                  >
                    {`Open ${row.label.split(' · ').slice(-1)[0]}`}
                  </button>
                )}
                <button
                  type="button"
                  className="adopt-row-remove"
                  aria-label={`Remove ${row.source}`}
                  onClick={() => remove(row.id)}
                >
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {report !== null && report.skipped.length > 0 ? (
        <ul className="adopt-skipped" data-skipped={report.skipped.length}>
          {report.skipped.map((line) => (
            <li className="adopt-skipped-line" key={line}>
              {line}
            </li>
          ))}
        </ul>
      ) : null}

      </section>

      <footer className="adopt-foot">
        <div className="adopt-foot-notes">
          <p className="adopt-local">{STAYS_LOCAL}</p>
        {/*
          The Gatekeeper note, where a first launch can see it.
          macOS refuses a normal double-click on an unsigned build, and the dialog it shows names a
          version and no repository, so the product says what happened and what to click rather than
          leaving a person to search for it. The same words are in `INSTALL.md`, which is the copy a
          person reads before they ever open the dmg.
        */}
        <p
          className="adopt-unsigned"
          data-adopt-unsigned
          title="This beta build has no code signing (that needs a paid developer account). If macOS said it could not verify Kepler, open System Settings → Privacy & Security, find the line naming Kepler and press Open Anyway. Nothing about your files is affected."
        >
          Unsigned beta · if macOS blocked it: Privacy &amp; Security → Open Anyway
        </p>
        </div>
        {report === null ? null : (
          <div className="adopt-acts" data-primary={openable ? 'row' : 'open'}>
            {/*
              One obvious next action, always. When the scan found a dataset it is that dataset's
              own button on its row; when it did not, pointing Kepler at a folder is the only useful
              thing a first launch can offer, and offering nothing would leave the two minutes
              ending on a screen that says "found 2 things" and no way to use either.
            */}
            {onOpenSample === undefined ? null : (
              <button
                type="button"
                className="adopt-sample"
                data-adopt-sample
                title="Open the bundled PushT sample: 206 episodes with a camera, ranked for quality on Data; Inspect plays one. No download, account or GPU."
                onClick={() => onOpenSample()}
              >
                Open the sample
              </button>
            )}
            {openable ? null : (
              <button type="button" className="adopt-open" onClick={() => onOpenFolder?.()}>
                Open a folder
              </button>
            )}
            <button type="button" className="adopt-done" data-adopt-done onClick={() => onDone?.()}>
              {empty ? 'Continue' : `Keep ${rows.length} and continue`}
            </button>
          </div>
        )}
      </footer>
      {canSignIn ? <StepDots step={1} /> : null}
    </section>
  );
}

function StepDots({ step }: { readonly step: number }): JSX.Element {
  return (
    <div className="adopt-steps" aria-hidden="true">
      {[0, 1].map((one) => (
        <span key={one} className="adopt-step" data-on={one === step ? 'yes' : 'no'} />
      ))}
    </div>
  );
}

/** The Ollama on this Mac, asked once: its model names, or null while asking or when absent. */
function useOllamaModels(): readonly string[] | null {
  const [models, setModels] = useState<readonly string[] | null>(null);
  useEffect(() => {
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (typeof bridge?.agentOllama !== 'function') return undefined;
    let live = true;
    void bridge
      .agentOllama()
      .then((probe) => {
        if (live) setModels(probe.state === 'detected' ? probe.models.map((model) => model.name) : []);
      })
      .catch(() => {
        if (live) setModels([]);
      });
    return () => {
      live = false;
    };
  }, []);
  return models;
}

/** One glyph per kind of find, so the list reads at a glance. */
function SourceIcon({ source, label }: { readonly source: string; readonly label: string }): JSX.Element {
  const Glyph = /dataset/i.test(label) ? Database : ({ datasets: Database, 'model-cache': Box, outputs: Activity, repository: GitBranch, 'shell-history': SquareTerminal, keybindings: Keyboard }[source] ?? Folder);
  return <Glyph size={16} strokeWidth={1.6} />;
}
