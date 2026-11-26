import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * The task card on disk, as the person wrote it.
 *
 * The card is a file a campaign keeps beside its takes, not something the app invents: this reads
 * every `*.yaml` under `tasks/` and hands back the one newest by modification order, so a lab that
 * edits its protocol between sessions records against the protocol it is running. The text comes
 * back unparsed because the schema belongs to the renderer's own module, and a main process that
 * re-implemented the parse would be a second copy of the thing being checked.
 */
export interface TaskCardFile {
  readonly path: string;
  readonly text: string;
}

const CARD_FOLDER = 'tasks';

/**
 * The newest card under `tasks/`, the folder's own index first.
 *
 * `tasks/index.yaml` wins when it exists because that is the file a campaign means when it says
 * "the card", and a folder of variants beside it is a history rather than a choice.
 */
export async function readTaskCard(root: string = process.cwd()): Promise<TaskCardFile> {
  const folder = path.join(root, CARD_FOLDER);
  let entries: string[];
  try {
    entries = await readdir(folder);
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === 'ENOENT') throw new Error(`no ${CARD_FOLDER}/ folder beside the app, so there is no card to record against`);
    throw error;
  }
  const cards = entries.filter((entry) => entry.endsWith('.yaml') || entry.endsWith('.yml')).sort();
  const chosen = cards.includes('index.yaml') ? 'index.yaml' : (cards[0] ?? null);
  if (chosen === null) throw new Error(`the ${CARD_FOLDER}/ folder holds no .yaml card`);
  const file = path.join(folder, chosen);
  return { path: file, text: await readFile(file, 'utf8') };
}
