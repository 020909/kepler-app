import { useEffect } from 'react';
import { useKeplerStore } from './store';
import { useLoopRun } from './loop-run';
import { ensureQueueDrain } from './loop-actions';
import { ensureStationHistory, goBack, goForward } from './history';

/** Is the key going into a field a person is typing in? Then ⌥↑ moves the caret, not the task. */
function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.closest('.monaco-editor') !== null;
}

function focusComposer(): void {
  window.setTimeout(() => document.querySelector<HTMLInputElement>('.loop-input')?.focus(), 0);
}

/**
 * The agent window's keys, as Devin lists them on its shortcuts page and Cursor binds them:
 * ⌘N a new task, ⌥↑ and ⌥↓ the previous and next task, ⌘[ and ⌘] back and forward between pages.
 * Mounted once by the app, so they work with the sidebar hidden.
 */
export function useAgentKeys(): void {
  useEffect(() => {
    ensureStationHistory();
    ensureQueueDrain();
    const onKey = (event: KeyboardEvent): void => {
      const mod = event.metaKey || event.ctrlKey;
      if (mod && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'n') {
        event.preventDefault();
        useLoopRun.getState().newTask();
        useKeplerStore.getState().setStation('loop');
        focusComposer();
        return;
      }
      if (mod && !event.shiftKey && !event.altKey && (event.key === '[' || event.key === ']')) {
        if (typing(event.target)) return;
        event.preventDefault();
        if (event.key === '[') goBack();
        else goForward();
        return;
      }
      if (event.key === '?' && !mod && !event.altKey && !typing(event.target)) {
        event.preventDefault();
        window.dispatchEvent(new CustomEvent('kepler:open-settings', { detail: { section: 'settings-shortcuts' } }));
        return;
      }
      if (event.altKey && !mod && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
        if (typing(event.target)) return;
        const { tasks, activeId } = useLoopRun.getState();
        if (tasks.length === 0) return;
        event.preventDefault();
        const index = tasks.findIndex((task) => task.id === activeId);
        const next = event.key === 'ArrowUp' ? (index <= 0 ? 0 : index - 1) : index < 0 ? 0 : Math.min(tasks.length - 1, index + 1);
        const target = tasks[next];
        if (target === undefined) return;
        useLoopRun.getState().open(target.id);
        useKeplerStore.getState().setStation('loop');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
