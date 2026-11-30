import type { IpcMain } from 'electron';
import type { PreflightReport, PreflightRequest } from '../../shared/preflight.ts';
import { rehearse } from '../preflight/index.ts';
import { tool, type AgentTool } from '../operation/tools.ts';

/** The rehearsal, on its own registration because it needs nothing but the folder. */
export const PREFLIGHT_REHEARSE = 'kepler:preflight:rehearse';

/**
 * It answers a report and never throws: a folder that will not resolve is a row that fails with the
 * reader's own sentence, so the surface has seven rows to show rather than an exception.
 */
export function registerPreflightIpc(ipcMain: IpcMain, environment: () => Promise<string | null>): void {
  ipcMain.handle(PREFLIGHT_REHEARSE, async (_event, request: PreflightRequest): Promise<PreflightReport> => {
    const python = request?.python ?? (await environment().catch(() => null));
    return rehearse(python === null ? request : { ...request, python });
  });
}

/**
 * The agent's door to the Launch Form's rehearsal (2.8). It answers seven rows and never throws, so a
 * model that asks before a run gets the same seven lines a person reads beside the submit button.
 */
export function preflightTools(environment: () => Promise<string | null>): readonly AgentTool[] {
  return [
    tool({
      name: 'rehearse_launch',
      description:
        'Rehearse a fit before it is submitted: seven rows — dataset, launcher config, checkpoint, interpreter, torch, policy shape, target — each answered by looking, each naming the field that failed.',
      channel: PREFLIGHT_REHEARSE,
      surface: 'the Launch Form\'s preflight rows',
      properties: {
        root: { type: 'string', description: 'the takes folder the fit would read, absolute' },
        configFile: { type: 'string', description: 'the launcher config the draft names' },
        checkpoint: { type: 'string', description: 'the checkpoint a resume would start from' },
        slug: { type: 'string', description: 'the kernel slug a fit would push to' },
      },
      required: ['root'],
      call: async (args) => {
        const request: PreflightRequest = {
          root: String(args['root']),
          ...(typeof args['configFile'] === 'string' ? { configFile: args['configFile'] } : {}),
          ...(typeof args['checkpoint'] === 'string' ? { checkpoint: args['checkpoint'] } : {}),
          ...(typeof args['slug'] === 'string' ? { slug: args['slug'] } : {}),
        };
        const python = request.python ?? (await environment().catch(() => null));
        return rehearse(python === null ? request : { ...request, python });
      },
      unexpected: (detail) => `cannot rehearse this launch (${detail}). Name the takes folder the fit would read`,
    }),
  ];
}
