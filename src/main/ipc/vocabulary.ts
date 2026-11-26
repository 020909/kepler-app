import type { IpcMain } from 'electron';
import { joinProjectVocabulary, type VocabularyJoinRequest, type VocabularyReading } from '../vocabulary/index.ts';

/** The vocabulary join: a robot's joints, a dataset's names, the modality slices and a policy's width. */
export const VOCABULARY_JOIN = 'kepler:vocabulary:join';

export function registerVocabularyIpc(ipcMain: IpcMain): void {
  ipcMain.handle(VOCABULARY_JOIN, (_event, request: VocabularyJoinRequest): Promise<VocabularyReading> =>
    joinProjectVocabulary(request ?? {}),
  );
}
