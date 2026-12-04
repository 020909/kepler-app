import { useCallback, useEffect, useState, type JSX } from 'react';
import type { McpServerView } from '../../../shared/mcp';
import type { SkillView } from '../../../shared/skills';
import { useWorkbench } from '@renderer/state/workbench';
import { refusalSentence } from '../../../shared/refusal';
import { Plus } from 'lucide-react';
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
  readonly presets: readonly {
    readonly id: string;
    readonly name: string;
    readonly transport: 'stdio' | 'http';
    readonly url: string;
    readonly description?: string;
    readonly command?: string;
    readonly args?: readonly string[];
  }[];
};

export function McpSection(): JSX.Element {
  const [list, setList] = useState<McpList | null>(null);
  const [refusal, setRefusal] = useState<{ id: string; sentence: string } | null>(null);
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
              title={
                <span className="tools-name">
                  <span className="tools-dot" data-on="no" aria-hidden="true" />
                  {preset.name}
                </span>
              }
              description={<span className="tools-meta clamp-1" title={preset.url}>{preset.description ?? preset.url}</span>}
              control={
                <Button
                  size="sm"
                  variant="outline"
                  type="button"
                  data-mcp-add={preset.id}
                  disabled={preset.command !== undefined && projectRoot === null}
                  title={preset.command !== undefined && projectRoot === null ? 'Open a folder first: this server is scoped to it' : undefined}
                  onClick={() =>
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
                          : { name: preset.name, transport: preset.transport, url: preset.url, preset: preset.id, enabled: true },
                      ),
                    )
                  }
                >
                  Add
                </Button>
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
  const bridge = typeof window === 'undefined' ? undefined : window.kepler;
  const available = typeof bridge?.skillsList === 'function';

  useEffect(() => {
    if (!available) return;
    let live = true;
    void bridge!
      .skillsList(root === null ? {} : { root })
      .then((next) => { if (live) setList(next as SkillListView); })
      .catch(() => { if (live) setList(null); });
    return () => { live = false; };
  }, [available, bridge, root]);

  return (
    <SettingsSection id="settings-skills" title="Skills">
      {list === null ? (
        <SettingsRow title="Skills" description={available ? 'Reading…' : 'Not in this build'} />
      ) : (
        <>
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
