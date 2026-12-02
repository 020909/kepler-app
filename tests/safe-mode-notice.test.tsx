// @vitest-environment jsdom
/**
 * The safe-mode line: the sentence the boot produced, or nothing at all.
 *
 * A normal launch must carry no banner and reserve no space, which is why the empty case asserts the
 * notice is absent from the document rather than merely empty.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SafeModeNotice } from '../src/renderer/src/components/SafeModeNotice.tsx';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('the safe-mode notice', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('renders the boot’s sentence unchanged, naming what is off', async () => {
    const sentence = 'safe mode: the last run (2026-12-02T04:30:00.000Z) ended in a fatal crash crash-0123456789ab, so this launch runs without the GPU process, without the 3D viewport and without the agent. Nothing is wrong with your files; a normal launch is one quit away.';
    await act(async () => root.render(<SafeModeNotice sentence={sentence} />));
    expect(container.querySelector('[data-safe-mode]')?.textContent).toBe(sentence);
  });

  it('renders nothing on a normal launch, not an empty banner', async () => {
    await act(async () => root.render(<SafeModeNotice sentence="" />));
    expect(container.querySelector('[data-safe-mode]')).toBeNull();
    expect(container.innerHTML).toBe('');
  });
});
