import { ModelRow } from './ModelRow';
import { Icon } from './kit/icons';
import { UpdatePanel } from './UpdatePanel';
import { ReportProblem } from './ReportProblem';
import { AboutBuild, DiagnosticsPanel, type ChannelReading, type DiagnosticsProbe } from './DiagnosticsPanel';
import { Fragment, useEffect, useRef, useState, type JSX } from 'react';
import { ThemeCards } from './ThemeCards';
import { ACCOUNT_HOST } from '../../../shared/account';
import { startTour } from './SpotlightTour';
import { AccountSection } from './AccountSettings';
import type { CredentialStatus } from '../../../main/credentials/index.ts';
import type { HubTokenStatus } from '../../../main/hub/token.ts';
import { BookOpen, Code2, Cpu, Info, Keyboard, Palette, Plug, RefreshCw, Search, Server, Shield, UserRound, Microchip } from 'lucide-react';
import { Kbd, KbdGroup } from './ui/kbd';
import { STATION_IDS, stationById } from '@renderer/design/shell';
import { RegistrySection } from './RegistrySection';
import { McpSection, SkillsSection } from './ToolsSettings';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { SettingsRow, SettingsSection } from './ui/settings-layout';
import './credentials.css';
import { ProfileSection } from './ProfileSettings';
import { ComputeSection } from './ComputeSettings';
import { BUG_REPORT_URL, FEEDBACK_URL } from '../../../shared/feedback-links';

/**
 * The person's own Kaggle credential.
 *
 * This exists because the environment variables were a developer's path: the number on the card
 * tonight came from a key that arrived through `KAGGLE_KEY`, which nobody who installs the dmg can
 * set. So the credential lives in the login keychain and this is where a person puts it there.
 *
 * The surface can state that a credential is present and whose it is. It cannot state the key, or
 * any part of it: a surface that can render four characters will render them into a screenshot, a
 * screen share or a bug report, and the only fix that holds is not having the value at all. That is
 * why the field clears on save and the status line carries a username and nothing else.
 */
/** The keys this window answers, in the order a person reaches for them. */
const SHORTCUT_ROWS: readonly { readonly label: string; readonly keys: readonly string[] }[] = [
  { label: 'New task', keys: ['⌘', 'N'] },
  { label: 'Commands', keys: ['⌘', 'K'] },
  { label: 'Open folder', keys: ['⌘', 'O'] },
  { label: 'Command palette', keys: ['⌘', '⇧', 'P'] },
  { label: 'Agent', keys: ['⌘', 'J'] },
  { label: 'Show or hide the sidebar', keys: ['⌘', 'B'] },
  { label: 'Back', keys: ['⌘', '['] },
  { label: 'Forward', keys: ['⌘', ']'] },
  { label: 'Previous task', keys: ['⌥', '↑'] },
  { label: 'Next task', keys: ['⌥', '↓'] },
  { label: 'Search settings', keys: ['⌘', 'F'] },
  { label: 'Shortcuts', keys: ['?'] },
  ...STATION_IDS.map((station, index) => ({ label: stationById(station).title, keys: ['⌘', String(index + 1)] })),
];

/** Every page the sheet has, in nav order; a section id is also the page it lives on. */
type PageId =
  | 'settings-appearance'
  | 'settings-editor'
  | 'settings-model'
  | 'settings-mcp'
  | 'settings-skills'
  | 'settings-kaggle'
  | 'settings-compute'
  | 'settings-privacy'
  | 'settings-profile'
  | 'settings-updates'
  | 'settings-shortcuts'
  | 'settings-about';

/** Pages that hold more than one section keep each section's own heading. */
const MULTI_SECTION: ReadonlySet<string> = new Set(['settings-appearance', 'settings-kaggle', 'settings-profile', 'settings-privacy']);

/** A section id from anywhere in the app, resolved to the page that holds it. */
export function pageForSection(section: string | null | undefined): PageId {
  if (section === 'settings-huggingface') return 'settings-kaggle';
  const known: readonly string[] = [
    'settings-appearance', 'settings-editor', 'settings-model', 'settings-mcp', 'settings-skills', 'settings-kaggle',
    'settings-compute', 'settings-privacy', 'settings-profile', 'settings-updates', 'settings-shortcuts', 'settings-about',
  ];
  return section !== null && section !== undefined && known.includes(section) ? (section as PageId) : 'settings-appearance';
}

export function CredentialsPanel({ onClose, section }: { readonly onClose: () => void; readonly section?: string | null }): JSX.Element {
  const [page, setPage] = useState<PageId>(() => pageForSection(section));
  useEffect(() => {
    if (section !== undefined && section !== null) setPage(pageForSection(section));
  }, [section]);
  const [status, setStatus] = useState<CredentialStatus | null>(null);
  /**
   * Which update channel this build is on, read once.
   *
   * Once, because it is a property of the build and cannot change while the window is open: the
   * Updates row and About both print this reading, and a read keyed on the probe would re-run on
   * every render of the sheet this panel lives in.
   */
  const [channel, setChannel] = useState<ChannelReading>('unread');
  const [username, setUsername] = useState('');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [sentence, setSentence] = useState<string | null>(null);

  /**
   * The Hugging Face token, which is a different credential from the Kaggle one and is kept in its
   * own item. Only presence and a sentence come back over the bridge; the field is a password input
   * and it clears on save, so the value is never held anywhere it could be read back out of the page.
   */
  const [hfStatus, setHfStatus] = useState<HubTokenStatus | null>(null);
  const [hfToken, setHfToken] = useState('');
  const [hfBusy, setHfBusy] = useState(false);
  const [hfSentence, setHfSentence] = useState<string | null>(null);

  useEffect(() => {
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (bridge?.hubTokenStatus === undefined) return undefined;
    let live = true;
    void bridge
      .hubTokenStatus()
      .then((next) => {
        if (live) setHfStatus(next);
      })
      .catch((reason: unknown) => {
        if (live) setHfSentence(`no answer from the keychain: ${reason instanceof Error ? reason.message : String(reason)}`);
      });
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (bridge?.credentialStatus === undefined) {
      setSentence('nothing read: this build exposes no credential channel');
      return;
    }
    let live = true;
    void bridge
      .credentialStatus()
      .then((next) => {
        if (live) setStatus(next);
      })
      .catch((reason: unknown) => {
        if (live) setSentence(`no answer from the keychain: ${reason instanceof Error ? reason.message : String(reason)}`);
      });
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    const read = typeof window === 'undefined' ? undefined : window.kepler?.updateChannel;
    if (read === undefined) {
      setChannel('failed');
      return undefined;
    }
    let live = true;
    void read()
      .then((answer) => {
        if (live) setChannel(answer);
      })
      .catch(() => {
        if (live) setChannel('failed');
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const bridge = typeof window === 'undefined' ? undefined : window.kepler;

  const save = (): void => {
    if (bridge?.saveCredential === undefined) return;
    setBusy(true);
    setSentence(null);
    void bridge
      .saveCredential({ username, key })
      .then((next) => {
        setStatus(next);
        setKey('');
        setUsername('');
        setSentence(`Saved to this Mac's login keychain for ${next.username ?? 'you'}. The key is never written to a record or a report, and it is never shown again.`);
      })
      .catch((reason: unknown) => {
        setSentence(`the keychain kept nothing: ${reason instanceof Error ? reason.message : String(reason)}`);
      })
      .finally(() => {
        setBusy(false);
      });
  };

  const forget = (): void => {
    if (bridge?.forgetCredential === undefined) return;
    setBusy(true);
    setSentence(null);
    void bridge
      .forgetCredential()
      .then((next) => {
        setStatus(next);
        setSentence(next.present ? 'something still answers for a credential, so it was not the only source' : 'Forgotten. A fit now refuses before it touches the network, and says where it looked.');
      })
      .catch((reason: unknown) => {
        setSentence(`the keychain refused: ${reason instanceof Error ? reason.message : String(reason)}`);
      })
      .finally(() => {
        setBusy(false);
      });
  };

  const state =
    status === null
      ? 'Checking'
      : status.present
        ? `Connected as ${status.username ?? 'unknown'}`
        : 'Not connected';

  /**
   * Saving the Hub token, which answers with the status and never with the token.
   *
   * The field clears on success for the same reason the Kaggle field does: a password input that
   * keeps its value keeps it in the DOM, and the sentence beside it is the only thing the surface is
   * allowed to say about what was saved.
   */
  const saveHf = (): void => {
    if (bridge?.hubTokenSave === undefined) return;
    setHfBusy(true);
    setHfSentence(null);
    void bridge
      .hubTokenSave({ token: hfToken })
      .then((next) => {
        setHfStatus(next);
        setHfToken('');
        setHfSentence(null);
      })
      .catch((reason: unknown) => {
        setHfSentence(`the keychain kept nothing: ${reason instanceof Error ? reason.message : String(reason)}`);
      })
      .finally(() => {
        setHfBusy(false);
      });
  };

  const forgetHf = (): void => {
    if (bridge?.hubTokenForget === undefined) return;
    setHfBusy(true);
    setHfSentence(null);
    void bridge
      .hubTokenForget()
      .then((next) => {
        setHfStatus(next);
        setHfSentence(null);
      })
      .catch((reason: unknown) => {
        setHfSentence(`the keychain refused: ${reason instanceof Error ? reason.message : String(reason)}`);
      })
      .finally(() => {
        setHfBusy(false);
      });
  };

  /**
   * The Hub token's two lines: what is saved, and what will be true of it once it is.
   *
   * The status line is short on screen and carries the full sentence in its `title`, because the
   * panel is a list of rows and a paragraph under every one of them is a wall. The sentence under
   * the field is the one thing a person must read before typing a secret into it.
   */
  const hfState = hfStatus === null ? 'Checking' : hfStatus.present ? 'Saved' : 'Not saved';
  const hfFull = hfStatus?.sentence ?? 'Stored in this Mac\u2019s login keychain and never shown again.';
  const hfShort = 'Stored in this Mac\u2019s login keychain and never shown again.';

  /**
   * The update row, wired to the two channels the preload exposes and nothing else.
   *
   * `downloaded` stays null because nothing in this beta fetches an update by itself: the check
   * verifies a signed manifest, the dmg is installed by hand, and a reveal button with no file
   * behind it would be a button that cannot act.
   */
  const update =
    bridge?.checkForUpdate === undefined
      ? undefined
      : {
          checkForUpdate: () => bridge.checkForUpdate(),
          revealUpdate: (request: { readonly version: string; readonly path: string }) => bridge.revealUpdate(request),
          downloaded: null,
        };

  /**
   * The diagnostics three, wired the same way: the channel read, the log folder, the bundle.
   *
   * `window.kepler` is the bridge's whole surface, and a method this build does not expose is
   * `undefined` here rather than a call that throws at the press — the panel stays mounted and its
   * buttons say why they cannot act.
   */
  const diagnostics: DiagnosticsProbe = {
    ...(bridge?.openLogsFolder === undefined ? {} : { openLogs: () => bridge.openLogsFolder() }),
    ...(bridge?.exportDiagnostics === undefined ? {} : { exportBundle: () => bridge.exportDiagnostics() }),
  };

  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<number | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  /** ⌘F puts the cursor in the search, as Devin binds it. */
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  /**
   * Hide every row whose words do not hold the query, and every section left with none. Read from
   * the rendered rows, so a row added to any section is searchable without a list kept by hand.
   */
  useEffect(() => {
    const body = bodyRef.current;
    if (body === null) return;
    const needle = query.trim().toLowerCase();
    let count = 0;
    for (const section of body.querySelectorAll<HTMLElement>(':scope > section')) {
      const title = (section.getAttribute('aria-label') ?? '').toLowerCase();
      const rows = [...section.querySelectorAll<HTMLElement>('[data-slot="settings-row"]')];
      let shown = 0;
      for (const row of rows) {
        const hit = needle === '' || title.includes(needle) || (row.textContent ?? '').toLowerCase().includes(needle);
        row.hidden = !hit;
        if (hit) shown += 1;
      }
      const sectionHit = needle === '' || shown > 0 || (rows.length === 0 && (section.textContent ?? '').toLowerCase().includes(needle));
      section.hidden = !sectionHit;
      if (sectionHit) count += Math.max(shown, 1);
    }
    setMatches(needle === '' ? null : count);
  }, [query]);

  // Grouped as T3 Code groups its settings nav: a heading over the sections it holds.
  const groups = [
    { heading: 'General', items: [{ id: 'settings-appearance', label: 'Appearance', Glyph: Palette }, { id: 'settings-editor', label: 'Editor', Glyph: Code2 }] },
    { heading: 'Agent', items: [{ id: 'settings-model', label: 'Models', Glyph: Cpu }, { id: 'settings-mcp', label: 'MCP servers', Glyph: Server }, { id: 'settings-skills', label: 'Skills', Glyph: BookOpen }] },
    { heading: 'Connections', items: [{ id: 'settings-kaggle', label: 'Integrations', Glyph: Plug }, { id: 'settings-compute', label: 'Compute', Glyph: Microchip }] },
    { heading: 'App', items: [{ id: 'settings-privacy', label: 'Privacy', Glyph: Shield }, { id: 'settings-profile', label: 'Profile', Glyph: UserRound }, { id: 'settings-updates', label: 'Updates', Glyph: RefreshCw }, { id: 'settings-shortcuts', label: 'Shortcuts', Glyph: Keyboard }, { id: 'settings-about', label: 'About', Glyph: Info }] },
  ] as const;
  const allItems: readonly { readonly id: PageId; readonly label: string }[] = groups.flatMap((group) => [...group.items] as { id: PageId; label: string }[]);
  const ALL_PAGES = allItems.map((item) => item.id);


  const sectionsFor = (one: PageId): JSX.Element | null => {
    switch (one) {
      case 'settings-appearance':
        return (
          <>
            <ThemeCards />
            <RegistrySection groupId="appearance" id="settings-appearance" title="Interface" exclude={['appearance.theme']} />
          </>
        );
      case 'settings-editor':
        return <RegistrySection groupId="editor" id="settings-editor" />;
      case 'settings-model':
        return (
          <section id="settings-model" aria-label="Model" className="models-page">
            <ModelRow open providers />
          </section>
        );
      case 'settings-mcp':
        return <McpSection />;
      case 'settings-skills':
        return <SkillsSection onUse={onClose} />;
      case 'settings-kaggle':
        return (
          <>
              <SettingsSection id="settings-kaggle" title="Kaggle">
                <SettingsRow
                  title="Account"
                  description="Fits run on Kaggle under this account."
                  status={
                    <span className={`cred-state${status?.present === true ? ' cred-state-on' : ''}`}>{state}</span>
                  }
                  control={
                    status?.present === true ? (
                      <Button variant="outline" size="sm" type="button" disabled={busy} onClick={forget}>
                        Forget
                      </Button>
                    ) : undefined
                  }
                />
                <SettingsRow title={status?.present === true ? 'Replace the key' : 'Connect'}>
                  <form
                    className="cred-form"
                    onSubmit={(event) => {
                      event.preventDefault();
                      save();
                    }}
                  >
                    <Input
                      aria-label="Username"
                      value={username}
                      onChange={(event) => setUsername(event.target.value)}
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="Username"
                    />
                    <Input
                      aria-label="API key"
                      type="password"
                      value={key}
                      onChange={(event) => setKey(event.target.value)}
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="API key"
                    />
                    <Button type="submit" size="sm" disabled={busy || username.trim() === '' || key.trim() === ''}>
                      {status?.present === true ? 'Replace' : 'Save'}
                    </Button>
                  </form>
                  {sentence === null ? null : <p className="cred-sentence">{sentence}</p>}
                </SettingsRow>
              </SettingsSection>
              <SettingsSection id="settings-huggingface" title="Hugging Face">
                <SettingsRow
                  title="Access token"
                  description="Gated and private datasets need one. Public datasets never do."
                  status={
                    <span
                      className={`cred-state${hfStatus?.present === true ? ' cred-state-on' : ''}`}
                      data-hub-token-state={hfStatus === null ? 'checking' : hfStatus.present ? 'saved' : 'absent'}
                      title={hfFull}
                    >
                      {hfState}
                    </span>
                  }
                  control={
                    hfStatus?.present === true ? (
                      <Button variant="outline" size="sm" type="button" disabled={hfBusy} onClick={forgetHf}>
                        Remove
                      </Button>
                    ) : undefined
                  }
                />
                <SettingsRow title={hfStatus?.present === true ? 'Replace the token' : 'Add a token'}>
                  <form
                    className="cred-form"
                    onSubmit={(event) => {
                      event.preventDefault();
                      saveHf();
                    }}
                  >
                    <Input
                      aria-label="Hugging Face token"
                      type="password"
                      value={hfToken}
                      onChange={(event) => setHfToken(event.target.value)}
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="hf_..."
                    />
                    <Button type="submit" size="sm" disabled={hfBusy || hfToken.trim() === ''}>
                      {hfStatus?.present === true ? 'Replace' : 'Save'}
                    </Button>
                  </form>
                  {hfSentence === null ? null : <p className="cred-sentence">{hfSentence}</p>}
                  <p className="cred-sentence" title={hfFull}>
                    {hfShort}
                  </p>
                </SettingsRow>
              </SettingsSection>
          </>
        );
      case 'settings-compute':
        return <ComputeSection kaggleReady={status === null ? null : status.present === true} />;
      case 'settings-privacy':
        return (
          <>
            <RegistrySection groupId="privacy" id="settings-privacy" />
            <SettingsSection id="settings-network" title="What reaches the network">
              <SettingsRow
                title="Kyros Labs account"
                description={`Only when you press Sign in, and only to ${ACCOUNT_HOST}. Runs, data and keys never go there.`}
              />
            </SettingsSection>
          </>
        );
      case 'settings-profile':
        return (
          <>
            <AccountSection />
            <ProfileSection />
          </>
        );
      case 'settings-updates':
        return (
            <SettingsSection id="settings-updates" title="Updates">
              <SettingsRow title="Version">
                <UpdatePanel probe={update} />
              </SettingsRow>
              <SettingsRow title="Diagnostics">
                <DiagnosticsPanel reading={channel} probe={diagnostics} />
              </SettingsRow>
            </SettingsSection>
        );
      case 'settings-shortcuts':
        return (
            <SettingsSection id="settings-shortcuts" title="Shortcuts">
              {SHORTCUT_ROWS.map((row) => (
                <SettingsRow
                  key={row.label}
                  title={row.label}
                  control={
                    <KbdGroup>
                      {row.keys.map((key) => (
                        <Kbd key={key}>{key}</Kbd>
                      ))}
                    </KbdGroup>
                  }
                />
              ))}
            </SettingsSection>
        );
      case 'settings-about':
        return (
            <SettingsSection id="settings-about" title="About">
              <SettingsRow
                title="Send feedback"
                description="Opens the Kyros Labs contact form in your browser. Kepler sends nothing itself."
                control={
                  <Button variant="outline" size="sm" type="button" data-feedback-send onClick={() => { window.open(FEEDBACK_URL, '_blank', 'noreferrer'); }}>
                    Send feedback
                  </Button>
                }
              />
              <SettingsRow
                title="Report a bug"
                description="Opens a new issue on GitHub. Attach the problem report below if it helps."
                control={
                  <Button variant="outline" size="sm" type="button" data-feedback-bug onClick={() => { window.open(BUG_REPORT_URL, '_blank', 'noreferrer'); }}>
                    Report a bug
                  </Button>
                }
              />
              <SettingsRow title="Report a problem">
                <ReportProblem write={bridge?.exportDiagnostics === undefined ? undefined : (request) => bridge.exportDiagnostics(request)} />
              </SettingsRow>
              <SettingsRow
              title="Tour"
              description="Four stops: the sidebar, the composer, Data and Evaluate."
              control={
                <Button variant="outline" size="sm" type="button" data-tour-replay onClick={() => { onClose(); startTour(); }}>
                  Replay
                </Button>
              }
            />
            <SettingsRow title="This build">
                <AboutBuild reading={channel} />
              </SettingsRow>
            </SettingsSection>
        );
      default:
        return null;
    }
  };

  return (
    <div className="cred-scrim" onClick={onClose}>
      <div className="cred" role="dialog" aria-modal="true" aria-label="Settings" onClick={(event) => event.stopPropagation()}>
        {/* The section list, after T3 Code's settings sidebar: one row per section, and a press scrolls to it. */}
        <nav className="cred-nav" aria-label="Settings sections">
          <p className="cred-nav-title">Settings</p>
          {/* After Cursor's and Devin's settings: a search over every row, ⌘F to reach it. */}
          <label className="cred-search">
            <Search size={13} strokeWidth={1.75} aria-hidden="true" />
            <input
              ref={searchRef}
              className="cred-search-input"
              data-settings-search
              type="search"
              placeholder="Search settings"
              aria-label="Search settings"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <kbd className="cred-search-kbd" aria-hidden="true">⌘F</kbd>
          </label>
          {groups.map((group) => (
            <div key={group.heading} className="cred-nav-group">
              <p className="cred-nav-heading">{group.heading}</p>
              {group.items.map(({ id, label, Glyph }) => (
                <button
                  key={id}
                  type="button"
                  className="cred-nav-item"
                  data-settings-goto={id}
                  aria-current={page === id && query.trim() === '' ? 'page' : undefined}
                  onClick={() => {
                    setQuery('');
                    setPage(id);
                    bodyRef.current?.scrollTo({ top: 0 });
                  }}
                >
                  <Glyph size={15} strokeWidth={1.6} />
                  {label}
                </button>
              ))}
            </div>
          ))}
        </nav>

        <div className="cred-body" ref={bodyRef} data-settings-query={query.trim() === '' ? 'none' : 'some'}>
          {matches === 0 ? <p className="cred-search-none" data-settings-none>No setting matches “{query.trim()}”</p> : null}
          <button type="button" className="cred-x" aria-label="Close settings" onClick={onClose}>
            <Icon name="close" />
          </button>

          {query.trim() === '' ? (
            <div className="cred-page" key={page} data-settings-page={page} data-single={MULTI_SECTION.has(page) ? 'no' : 'yes'}>
              <h2 className="cred-page-title">{allItems.find((item) => item.id === page)?.label ?? 'Settings'}</h2>
              {sectionsFor(page)}
            </div>
          ) : (
            ALL_PAGES.map((one) => <Fragment key={one}>{sectionsFor(one)}</Fragment>)
          )}

          <div className="cred-foot">
            <Button variant="ghost" size="sm" type="button" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
