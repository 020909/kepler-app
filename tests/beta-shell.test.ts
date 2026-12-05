import { describe, expect, it } from 'vitest';
import { shellChrome } from '../src/renderer/src/design/shell';

describe('shell chrome (beta)', () => {
  it('shows no robot bar and no dock with nothing open', () => {
    for (const station of ['record', 'visualise', 'replay', 'train'] as const) {
      expect(shellChrome({ station, project: null, runsRead: false, jobRunning: false })).toEqual({ fullBar: false, dock: false });
    }
  });
  it('keeps the full bar where runs are read or a project is open', () => {
    expect(shellChrome({ station: 'train', project: '/p', runsRead: true, jobRunning: false }).fullBar).toBe(true);
    expect(shellChrome({ station: 'visualise', project: null, runsRead: true, jobRunning: false }).fullBar).toBe(true);
    expect(shellChrome({ station: 'data', project: '/p', runsRead: true, jobRunning: false }).fullBar).toBe(false);
  });
  it('shows the dock while a job runs, and on Code and Train with a project', () => {
    expect(shellChrome({ station: 'data', project: null, runsRead: false, jobRunning: true }).dock).toBe(true);
    expect(shellChrome({ station: 'code', project: '/p', runsRead: false, jobRunning: false }).dock).toBe(true);
    expect(shellChrome({ station: 'code', project: null, runsRead: false, jobRunning: false }).dock).toBe(false);
    expect(shellChrome({ station: 'record', project: '/p', runsRead: false, jobRunning: false }).dock).toBe(false);
  });
});
