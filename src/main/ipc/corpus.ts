import type { AttemptBook } from '../attempts/index.ts';
import type { CorpusRow } from '../../shared/corpus.ts';
import type { IpcMain } from 'electron';
import type { RemoteView } from '../../shared/remote.ts';
import type { RigRecord } from '../../shared/rig.ts';
import { readCorpus } from '../corpus/index.ts';
import { fossilIndex } from './helpers.ts';
import { RIG_RECORD } from './rig.ts';

export const CORPUS_READ = 'kepler:corpus:read';

export function registerCorpusIpc(
  ipcMain: IpcMain,
  book: AttemptBook,
  takesOf: (attemptId: string) => Promise<number>,
  sightings: () => Promise<ReadonlyMap<string, RemoteView>>,
  rigs: {
    readonly read: () => Promise<Map<string, RigRecord>>;
    readonly write: (attemptId: string) => Promise<RigRecord>;
    readonly checkpointOf: (record: Record<string, unknown> & { plan: { argv: readonly string[]; attemptId: string } }) => Promise<string | null>;
  },
): void {
  ipcMain.handle(CORPUS_READ, async (_event, request?: { root?: string }): Promise<readonly CorpusRow[]> => {
    const root = request?.root;
    const index =
      typeof root === 'string' && root.trim() !== ''
        ? await fossilIndex(root).catch(() => null)
        : null;
    const views = await sightings();
    return readCorpus({
      book,
      takesOf,
      serviceOf: (record) => views.get(record.id)?.service ?? 'this machine',
      index,
      rigs: await rigs.read(),
      checkpointOf: (record) => rigs.checkpointOf(record as never),
    });
  });

  /**
   * The rig, written before the run starts.
   *
   * This is the only moment the machine is the machine that ran it, so it is asked for here rather
   * than reconstructed later from a record that never held it.
   */
  ipcMain.handle(RIG_RECORD, async (_event, attemptId: unknown): Promise<RigRecord> => rigs.write(String(attemptId)));
}
