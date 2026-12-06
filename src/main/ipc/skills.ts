/**
 * The skills channels and the agent's `run_skill` tool, from one library.
 *
 * The reads and the tool call the same `read`, so a skill the settings list cannot find is a skill
 * the agent cannot run and the two say the same sentence. The install/remove channels are the only
 * writers: they write a pack's or a reviewed URL's text into `~/.kepler/skills` and record it in the
 * manifest, and Remove deletes only what that manifest claims. A skill a person wrote is never
 * rewritten; installing over an unclaimed folder is refused by name.
 */
import type { IpcMain } from 'electron';
import type {
  SkillInstallResult,
  SkillPacksView,
  SkillResult,
  SkillUrlReview,
  SkillView,
} from '../../shared/skills.ts';
import { tool, ToolRefusal, type AgentTool } from '../operation/tools.ts';
import type { SkillLibrary, SkillList } from '../skills/index.ts';
import { SKILL_READ } from '../skills/channel.ts';
import { SkillInstaller } from '../skills/install.ts';

export const SKILLS_LIST = 'kepler:skills:list';

/** The packs this build offers, and what the person has installed from them or from a URL. */
export const SKILLS_PACKS = 'kepler:skills:packs';
export const SKILLS_INSTALL_PACK = 'kepler:skills:install-pack';
export const SKILLS_REMOVE = 'kepler:skills:remove';
export const SKILLS_URL_REVIEW = 'kepler:skills:url-review';
export const SKILLS_URL_INSTALL = 'kepler:skills:url-install';

/** The list a settings section renders: the skills, the empty sentence, and the broken folders. */
export function registerSkillsIpc(ipcMain: IpcMain, library: SkillLibrary): void {
  /** The installer writes only under the library's own user root; a second root could disagree. */
  const installer = new SkillInstaller({ user: library.userRoot });
  ipcMain.handle(SKILLS_LIST, (_event, request: { root?: string }): Promise<SkillList> => {
    const root = typeof request?.root === 'string' && request.root.trim() !== '' ? request.root : null;
    return library.list(root);
  });
  ipcMain.handle(SKILL_READ, (_event, request: { id?: string; root?: string }): Promise<SkillResult<SkillView>> => {
    const root = typeof request?.root === 'string' && request.root.trim() !== '' ? request.root : null;
    return library.read(String(request?.id ?? ''), root);
  });
  ipcMain.handle(SKILLS_PACKS, (): Promise<SkillPacksView> => installer.view());
  ipcMain.handle(SKILLS_INSTALL_PACK, (_event, request: { packId?: unknown }): Promise<SkillInstallResult> =>
    installer.installPack(String(request?.packId ?? '')),
  );
  ipcMain.handle(SKILLS_REMOVE, (_event, request: { id?: unknown }): Promise<SkillInstallResult> =>
    installer.remove(String(request?.id ?? '')),
  );
  ipcMain.handle(SKILLS_URL_REVIEW, async (_event, request: { url?: unknown }): Promise<{ readonly ok: true; readonly review: SkillUrlReview } | { readonly ok: false; readonly sentence: string }> =>
    installer.reviewUrl(String(request?.url ?? '')),
  );
  ipcMain.handle(SKILLS_URL_INSTALL, (_event, request: { url?: unknown; confirm?: unknown }): Promise<SkillInstallResult> =>
    installer.installUrl({ url: String(request?.url ?? ''), confirm: request?.confirm === true }),
  );
}

/** The agent's door: one tool that returns a skill's steps and the tools those steps name. */
export function skillTools(library: SkillLibrary, channel: string): readonly AgentTool[] {
  return [
    tool({
      name: 'run_skill',
      description:
        'Load a saved procedure by name and get its numbered steps and the tools they use. Follow the steps in order; each tool call you make is recorded, so the procedure is visible in the transcript.',
      channel,
      surface: 'the Skills list in Settings, and the agent pane',
      properties: {
        name: { type: 'string', description: 'The skill id, for example audit-urdf. Use exactly the id the list names.' },
      },
      required: ['name'],
      call: async (args, context) => {
        const id = String(args['name'] ?? '').trim();
        const found = await library.read(id, context.root);
        if (!found.ok) throw new ToolRefusal(found.refusal.sentence);
        return {
          id: found.value.id,
          title: found.value.title,
          description: found.value.description,
          steps: found.value.steps.map((one) => `${one.index}. ${one.text}`),
          tools: found.value.tools,
        };
      },
      unexpected: (detail) => `the skill could not be read: ${detail}`,
    }),
  ];
}
