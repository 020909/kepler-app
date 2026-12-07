import { create } from 'zustand';

/**
 * What the agent conversation on Home is doing, readable from anywhere in the window.
 *
 * The conversation itself lives in Home's OperationPane, which stays mounted behind the other pages;
 * this is only the part the sidebar and the status bar need to show it is still working and to take a
 * person back to it with one press.
 */
export interface AgentActivity {
  /** The sentence the person asked, or null when nothing has been asked in this window. */
  readonly prompt: string | null;
  readonly running: boolean;
  /** Seconds since the answer started, while it runs. */
  readonly startedAt: number | null;
  /** True once an answer landed that the person has not looked at. */
  readonly unread: boolean;
  readonly set: (next: Partial<Pick<AgentActivity, 'prompt' | 'running' | 'startedAt' | 'unread'>>) => void;
}

export const useAgentActivity = create<AgentActivity>((set) => ({
  prompt: null,
  running: false,
  startedAt: null,
  unread: false,
  set: (next) => set(next),
}));
