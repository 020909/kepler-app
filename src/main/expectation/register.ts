/**
 * The expectation's three channels: write it, read it back, confirm it.
 *
 * A registrar of its own, mounted from the same list as every other, because the expectation is a
 * record with its own table rather than a facet of the dataset or the attempt: the launch surface
 * writes one, the brief reads it, and the accept beside the number confirms it.
 *
 * The store is built from the profile folder the registrar is handed, the way the shelf and the
 * registry build theirs, so nothing here reaches into the boot path for a collaborator.
 */
import path from 'node:path';
import type { IpcMain } from 'electron';
import type { ExpectationRead, ExpectationConfirmRequest, ExpectationWrite } from '../../shared/expectation.ts';
import { ExpectationBook } from './book.ts';

export const EXPECTATION_WRITE = 'kepler:expectation:write';
export const EXPECTATION_READ = 'kepler:expectation:read';
export const EXPECTATION_CONFIRM = 'kepler:expectation:confirm';

function positive(value: unknown, field: string): number {
  const number = typeof value === 'number' ? value : Number.NaN;
  if (!Number.isFinite(number)) throw new Error(`Kepler needs ${field} as a number, and was given ${String(value)}`);
  return number;
}

function episodesOf(value: unknown): readonly number[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => (typeof entry === 'number' ? entry : Number(entry)))
    .filter((entry) => Number.isFinite(entry));
}

export function registerExpectationIpc(ipcMain: IpcMain, userData: string): void {
  const book = new ExpectationBook({ file: path.join(userData, 'profile', 'expectations.db') });

  ipcMain.handle(EXPECTATION_WRITE, (_event, request: ExpectationWrite): ExpectationRead => {
    const attemptId = String(request?.attemptId ?? '').trim();
    if (attemptId === '') throw new Error('an expectation belongs to an attempt, and this one names none');
    const record = book.write({
      attemptId,
      change: String(request?.change ?? '').trim(),
      expectedRate: positive(request?.expectedRate, 'the expected rate'),
      tolerancePoints: positive(request?.tolerancePoints, 'the band'),
      episodes: episodesOf(request?.episodes),
    });
    return { record };
  });

  ipcMain.handle(EXPECTATION_READ, (_event, request: { attemptIds?: readonly string[] }): ExpectationRead => {
    const ids = (request?.attemptIds ?? []).map((id) => String(id));
    const records = book.readMany(ids);
    return { record: records[0] ?? null, records };
  });

  ipcMain.handle(EXPECTATION_CONFIRM, (_event, request: ExpectationConfirmRequest): ExpectationRead => {
    const attemptId = String(request?.attemptId ?? '').trim();
    if (attemptId === '') throw new Error('a confirmation belongs to an attempt, and this one names none');
    return { record: book.confirm(attemptId, request?.surprise ?? null) };
  });
}
