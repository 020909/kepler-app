import { ServiceMark } from './ServiceMark';
import { useCallback, useEffect, useState, type JSX } from 'react';
import type { McpPreset, McpServerView } from '../../../shared/mcp';
import type { SkillPacksView, SkillUrlReview, SkillView } from '../../../shared/skills';
import { useWorkbench } from '@renderer/state/workbench';
import { refusalSentence } from '../../../shared/refusal';
import { Download, Plus, Trash2 } from 'lucide-react';
import { Button } from './ui/button';
import { fillComposer } from '@renderer/state/loop-actions';
import { SettingsRow, SettingsSection } from './ui/settings-layout';
import './tools-settings.css';

/**
 * MCP servers and skills in Settings (CAPY-UI-REQUESTS 3 and 4).
 *
 * The rows follow OpenWork's provider list: a status dot, the name, the target in mono, and one
 * action on the right. A refusal prints under the row that was pressed, in the row's own words.
 */

type McpList = {
  readonly servers: readonly McpServerView[];
  readonly sentence: string;
  readonly presets: readonly McpPreset[];
};

export function McpSection(): JSX.Element {
  const [list, setList] = useState<McpList | null>(null);
  const [refusal, setRefusal] = useState<{ id: string; sentence: string } | null>(null);
  /** Each hosted preset's token, held only until its Add is pressed; the main process puts it in the keychain. */
  const [presetKeys, setPresetKeys] = useState<Readonly<Record<string, string>>>({});
  const bridge = typeof window === 'undefined' ? undefined : window.kepler;
  /** The open project: the filesystem connector is scoped to it and to nothing wider. */
  const projectRoot = useWorkbench((state) => state.root);
  const available = typeof bridge?.mcpList === 'function';

  const refresh = useCallback(() => {
    if (!available) return;
    void bridge!.mcpList().then((next) => setList(next as McpList)).catch(() => setList(null));
  }, [available, bridge]);
  useEffect(refresh, [refresh]);

  const act = (id: string, call: Promise<{ ok: boolean; refusal?: { sentence: string } }>): void => {
    setRefusal(null);
    void call
      .then((answer) => {
        if (!answer.ok && answer.refusal !== undefined) setRefusal({ id, sentence: answer.refusal.sentence });
        refresh();
      })
      .catch((error: unknown) => setRefusal({ id, sentence: refusalSentence(error) }));
  };

  const added = new Set((list?.servers ?? []).map((server) => server.preset));
  const presets = (list?.presets ?? []).filter((preset) => !added.has(preset.id));

  return (
    <SettingsSection id="settings-mcp" title="MCP servers">
      {list === null ? (
        <SettingsRow title="Servers" description={available ? 'Reading…' : 'Not in this build'} />
      ) : (
        <>
          {list.servers.map((server) => (
            <SettingsRow
              key={server.id}
              leading={<ServiceMark id={server.preset ?? null} />}
              title={
                <span className="tools-name">
                  <span className="tools-dot" data-on={server.enabled ? 'yes' : 'no'} aria-hidden="true" />
                  {server.name}
                </span>
              }
              description={
                <span className="tools-meta mono clamp-1" title={server.target}>
                  {`${server.transport} · ${server.target}${server.approved.length === 0 ? '' : ` · ${server.approved.length} approved`}`}
                </span>
              }
              control={
                <span className="tools-actions">
                  <Button
                    variant="outline"
                    size="sm"
                    type="button"
                    data-mcp-toggle={server.id}
                    onClick={() => act(server.id, bridge!.mcpEnable({ id: server.id, enabled: !server.enabled }))}
                  >
                    {server.enabled ? 'Turn off' : 'Turn on'}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    type="button"
                    data-mcp-remove={server.id}
                    onClick={() => act(server.id, bridge!.mcpRemove({ id: server.id }))}
                  >
                    Remove
                  </Button>
                </span>
              }
            >
              {refusal?.id === server.id ? <p className="tools-refusal" role="alert">{refusal.sentence}</p> : null}
            </SettingsRow>
          ))}
          {presets.map((preset) => (
            <SettingsRow
              key={preset.id}
              leading={<ServiceMark id={preset.id} />}
              title={
                <span className="tools-name">
                  <span className="tools-dot" data-on="no" aria-hidden="true" />
                  {preset.name}
                </span>
              }
              description={<span className="tools-meta clamp-1" title={preset.url}>{preset.description ?? preset.url}</span>}
              control={
                <span className="tools-preset-add">
                  {preset.needsKey === true ? (
                    <input
                      className="tools-preset-key"
                      data-mcp-key={preset.id}
                      type="password"
                      autoComplete="off"
                      aria-label={`${preset.name} API key`}
                      placeholder="API key"
                      value={presetKeys[preset.id] ?? ''}
                      onChange={(event) => setPresetKeys((current) => ({ ...current, [preset.id]: event.target.value }))}
                    />
                  ) : null}
                  <Button
                    size="sm"
                    variant="outline"
                    type="button"
                    data-mcp-add={preset.id}
                    disabled={(preset.command !== undefined && projectRoot === null) || (preset.needsKey === true && (presetKeys[preset.id] ?? '').trim() === '')}
                    title={
                      preset.command !== undefined && projectRoot === null
                        ? 'Open a folder first: this server is scoped to it'
                        : preset.needsKey === true && (presetKeys[preset.id] ?? '').trim() === ''
                          ? 'Paste the key first: the hosted server rejects an unauthenticated call'
                          : undefined
                    }
                    onClick={() => {
                      const key = (presetKeys[preset.id] ?? '').trim();
                      setPresetKeys((current) => ({ ...current, [preset.id]: '' }));
                      act(
                        preset.id,
                        bridge!.mcpSave(
                          preset.transport === 'stdio' && preset.command !== undefined
                            ? {
                                name: preset.name,
                                transport: 'stdio',
                                command: preset.command,
                                args: (preset.args ?? []).map((arg) => (arg === '{root}' ? (projectRoot ?? '') : arg)),
                                preset: preset.id,
                                enabled: projectRoot !== null,
                              }
                            : {
                                name: preset.name,
                                transport: preset.transport,
                                url: preset.url,
                                preset: preset.id,
                                enabled: true,
                                ...(preset.needsKey === true ? { secrets: { Authorization: `Bearer ${key}` } } : {}),
                              },
                        ),
                      );
                    }}
                  >
                    Add
                  </Button>
                </span>
              }
            >
              {refusal?.id === preset.id ? <p className="tools-refusal" role="alert">{refusal.sentence}</p> : null}
            </SettingsRow>
          ))}
          {list.servers.length === 0 && presets.length === 0 ? <SettingsRow title="No servers" /> : null}
        </>
      )}
    </SettingsSection>
  );
}

type SkillListView = { readonly skills: readonly SkillView[]; readonly sentence: string; readonly problems: readonly { readonly folder: string; readonly sentence: string }[] };

const SOURCE_WORDS: Record<string, string> = { project: 'Project', user: 'Yours', builtin: 'Built in' };

export function SkillsSection({ onUse }: { readonly onUse?: () => void } = {}): JSX.Element {
  const root = useWorkbench((state) => state.root);
  const [list, setList] = useState<SkillListView | null>(null);
  const [packs, setPacks] = useState<SkillPacksView | null>(null);
  const [url, setUrl] = useState('');
  const [review, setReview] = useState<SkillUrlReview | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ readonly ok: boolean; readonly text: string } | null>(null);
  const bridge = typeof window === 'undefined' ? undefined : window.kepler;
  const available = typeof bridge?.skillsList === 'function';
  const installable = typeof bridge?.skillsInstallPack === 'function';

  const refresh = useCallback(() => {
    if (!available) return;
    void Promise.all([
      bridge!.skillsList(root === null ? {} : { root }),
      typeof bridge!.skillsPacks === 'function' ? bridge!.skillsPacks().catch(() => null) : Promise.resolve(null),
    ])
      .then(([next, nextPacks]) => {
        setList(next as SkillListView);
        setPacks(nextPacks as SkillPacksView | null);
      })
      .catch(() => setList(null));
  }, [available, bridge, root]);

  useEffect(refresh, [refresh]);

  const act = (call: Promise<{ readonly ok: boolean; readonly sentence?: string; readonly title?: string }>, done: string): void => {
    setBusy(true);
    setNote(null);
    void call
      .then((answer) => {
        setNote({ ok: answer.ok, text: answer.ok ? (answer.title === undefined ? done : `${done} ${answer.title}.`) : (answer.sentence ?? 'the install was refused') });
        if (answer.ok) refresh();
      })
      .catch((error: unknown) => setNote({ ok: false, text: refusalSentence(error) }))
      .finally(() => setBusy(false));
  };

  const installed = new Set((packs?.installed ?? []).map((one) => one.id));

  return (
    <SettingsSection id="settings-skills" title="Skills">
      {list === null ? (
        <SettingsRow title="Skills" description={available ? 'Reading…' : 'Not in this build'} />
      ) : (
        <>
          {packs === null || !installable ? null : (
            <>
              {packs.packs.map((pack) => (
                <SettingsRow
                  key={pack.id}
                  title={pack.title}
                  description={`${pack.description} · ${pack.skills.length} skills`}
                  control={
                    <span className="skills-install-action">
                      <Button
                        size="sm"
                        variant="outline"
                        type="button"
                        data-skill-pack={pack.id}
                        disabled={busy}
                        onClick={() => act(bridge!.skillsInstallPack({ packId: pack.id }), 'Installed')}
                      >
                        <Download size={14} strokeWidth={1.75} aria-hidden="true" /> Install
                      </Button>
                    </span>
                  }
                />
              ))}
              {packs.problem === null ? null : <SettingsRow title="Manifest" description={<span className="tools-refusal">{packs.problem}</span>} />}
            </>
          )}
          {installable ? (
            <div className="skills-url" data-skill-url-box>
              <p className="skills-url-label">Install from GitHub</p>
              <div className="skills-url-row">
                <input
                  className="skills-url-input mono"
                  data-skill-url
                  type="url"
                  value={url}
                  spellCheck={false}
                  placeholder="https://github.com/lab/skills/blob/main/my-skill/SKILL.md"
                  aria-label="GitHub SKILL.md URL"
                  onChange={(event) => {
                    setUrl(event.target.value);
                    setReview(null);
                    setNote(null);
                  }}
                />
                <Button
                  size="sm"
                  variant="outline"
                  type="button"
                  data-skill-url-review
                  disabled={busy || url.trim() === ''}
                  onClick={() => {
                    setBusy(true);
                    setNote(null);
                    setReview(null);
                    void bridge!
                      .skillsUrlReview({ url: url.trim() })
                      .then((answer) => {
                        if (answer.ok) setReview(answer.review);
                        else setNote({ ok: false, text: answer.sentence });
                      })
                      .catch((error: unknown) => setNote({ ok: false, text: refusalSentence(error) }))
                      .finally(() => setBusy(false));
                  }}
                >
                  Review
                </Button>
              </div>
              <p className="skills-url-hint">A GitHub page or raw link to one SKILL.md, under 256 KB. Nothing is written until you read the preview and install it.</p>
              {review === null ? null : (
                <div className="skills-preview" data-skill-url-preview={review.id}>
                  <p className="skills-preview-title">
                    {review.title}
                    <span className="mono">{review.id}</span>
                  </p>
                  <p className="skills-preview-sentence">{review.sentence}</p>
                  <ol className="skills-preview-steps">
                    {review.steps.map((step) => (
                      <li key={step}>{step}</li>
                    ))}
                  </ol>
                  <Button size="sm" type="button" data-skill-url-install disabled={busy} onClick={() => act(bridge!.skillsUrlInstall({ url: review.url, confirm: true }), 'Installed')}>
                    Install this skill
                  </Button>
                </div>
              )}
            </div>
          ) : null}
          {note === null ? null : (
            <p className={note.ok ? 'skills-note' : 'tools-refusal'} role={note.ok ? 'status' : 'alert'} data-skill-note={note.ok ? 'ok' : 'refused'}>
              {note.text}
            </p>
          )}
          {/* K30: a gallery in Antigravity's Customizations manner: two columns, a tile, the name, one line, the action on the right. */}
          <div className="skills-grid" data-skills-grid>
            {list.skills.map((skill) => (
              <div key={`${skill.source}:${skill.id}`} className="skills-card" data-skill={skill.id} title={`${skill.description}\n${skill.steps.length} ${skill.steps.length === 1 ? 'step' : 'steps'}${skill.tools.length === 0 ? '' : ` · ${skill.tools.join(', ')}`} · ${skill.folder}`}>
                {/* K31 (M6): a monogram per skill instead of one generic sparkle on every tile. */}
                <span className="skills-tile" aria-hidden="true" data-skill-monogram>
                  {skill.title.trim().slice(0, 1).toUpperCase()}
                </span>
                <span className="skills-text">
                  <span className="skills-title">
                    {skill.title}
                    <span className="skills-source" data-skill-source={skill.source}>{SOURCE_WORDS[skill.source] ?? skill.source}</span>
                  </span>
                  <span className="skills-desc clamp-1">{skill.description}</span>
                </span>
                <span className="skills-card-actions">
                  {installed.has(skill.id) ? (
                    <button
                      type="button"
                      className="skills-use"
                      data-skill-remove={skill.id}
                      aria-label={`Remove ${skill.title}`}
                      title="Remove the copy this application installed; a skill you wrote is never touched"
                      disabled={busy}
                      onClick={() => act(bridge!.skillsRemove({ id: skill.id }), 'Removed')}
                    >
                      <Trash2 size={15} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="skills-use"
                    data-skill-use={skill.id}
                    aria-label={`Use ${skill.title} in the composer`}
                    title={`Put /${skill.id} in Home's composer`}
                    onClick={() => {
                      fillComposer(`/${skill.id} `);
                      onUse?.();
                    }}
                  >
                    <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </span>
              </div>
            ))}
          </div>
          {list.skills.length === 0 ? <SettingsRow title="No skills" description={list.sentence} /> : null}
          {list.problems.map((problem) => (
            <SettingsRow
              key={problem.folder}
              title={<span className="mono clamp-1" title={problem.folder}>{problem.folder}</span>}
              description={<span className="tools-refusal clamp-1" title={problem.sentence}>{problem.sentence}</span>}
            />
          ))}
        </>
      )}
    </SettingsSection>
  );
}
