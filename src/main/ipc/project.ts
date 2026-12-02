import type { IpcMain } from 'electron';
import type {
  ProjectReadRequest,
  ProjectWriteRequest,
  SymbolReferenceRequest,
  SymbolRenameRequest,
} from '../../shared/project.ts';
import { findSymbolReferences, readProjectFile, readProjectTree, renameSymbol, writeProjectFile } from '../project/index.ts';

export const PROJECT_TREE = 'kepler:project:tree';

export const PROJECT_READ = 'kepler:project:read';

export const PROJECT_WRITE = 'kepler:project:write';

export const SYMBOL_REFERENCES = 'kepler:symbol:references';

export const SYMBOL_RENAME = 'kepler:symbol:rename';

export function registerProjectIpc(ipcMain: IpcMain): void {
  ipcMain.handle(PROJECT_TREE, (_event, root: unknown) => readProjectTree(String(root)));
  ipcMain.handle(PROJECT_READ, (_event, request: ProjectReadRequest) =>
    readProjectFile(request.root, request.file),
  );
  ipcMain.handle(PROJECT_WRITE, (_event, request: ProjectWriteRequest) =>
    writeProjectFile(request.root, request.file, request.text),
  );
  ipcMain.handle(SYMBOL_REFERENCES, (_event, request: SymbolReferenceRequest) =>
    findSymbolReferences(request.root, request.symbol, request.definition ?? null),
  );
  ipcMain.handle(SYMBOL_RENAME, (_event, request: SymbolRenameRequest) =>
    renameSymbol(request.root, request.symbol, request.to, request.definition ?? null),
  );
}
