import { useCallback, useEffect, useLayoutEffect, useState, type JSX } from 'react';
import { useKeplerStore } from '@renderer/state/store';

/** `start` asks for the tour on the next Home; `done` means it was finished or skipped. */
export const TOUR_KEY = 'kepler.tour';
export const TOUR_EVENT = 'kepler:tour-start';

interface Step {
  readonly target: string;
  readonly title: string;
  readonly line: string;
  readonly side: 'right' | 'bottom' | 'top';
}

/** Four places, in the order the work runs. One line each. */
const STEPS: readonly Step[] = [
  { target: '.rail', title: 'Everything is in the sidebar', line: 'Home is where you ask. Data, Train, Evaluate and Code are the workbench; the rest sits under More.', side: 'right' },
  { target: '.loop-command', title: 'Ask in plain words', line: 'Run tests a task in simulation. Ask talks to the agent about your runs, data and code.', side: 'bottom' },
  { target: '[data-station="data"]', title: 'Data finds the bad episodes', line: 'Open a dataset and every episode is ranked worst first. Inspect opens the exact moment.', side: 'right' },
  { target: '[data-station="evaluate"]', title: 'Evaluate and compare', line: 'Test a model on a benchmark and compare two with an honest interval, not a single number.', side: 'right' },
];

const PAD = 6;

export function startTour(): void {
  try {
    window.localStorage.setItem(TOUR_KEY, 'start');
  } catch {
    // The event below still starts it in this window.
  }
  useKeplerStore.getState().setStation('loop');
  window.dispatchEvent(new CustomEvent(TOUR_EVENT));
}

function finish(): void {
  try {
    window.localStorage.setItem(TOUR_KEY, 'done');
  } catch {
    // Nothing to keep.
  }
}

/**
 * The first-time tour, after Antigravity's and Linear's: the window dims, the place being described
 * is cut out of the dim with a soft ring, and a card beside it says what it is. Esc or Skip ends it
 * for good; ← → step; Replay lives in the palette and in Settings › About.
 */
export function SpotlightTour(): JSX.Element | null {
  const [index, setIndex] = useState<number | null>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const station = useKeplerStore((state) => state.station);

  useEffect(() => {
    const maybeStart = (): void => {
      let wanted = false;
      try {
        wanted = window.localStorage.getItem(TOUR_KEY) === 'start';
      } catch {
        wanted = false;
      }
      if (wanted) window.setTimeout(() => setIndex(0), 450);
    };
    maybeStart();
    window.addEventListener(TOUR_EVENT, maybeStart);
    return () => window.removeEventListener(TOUR_EVENT, maybeStart);
  }, []);

  const step = index === null ? null : (STEPS[index] ?? null);

  const measure = useCallback((): void => {
    if (step === null) return;
    const element = document.querySelector(step.target);
    setRect(element === null ? null : element.getBoundingClientRect());
  }, [step]);

  useLayoutEffect(() => {
    measure();
    if (step === null) return undefined;
    window.addEventListener('resize', measure);
    const timer = window.setInterval(measure, 400);
    return () => {
      window.removeEventListener('resize', measure);
      window.clearInterval(timer);
    };
  }, [measure, step, station]);

  const close = useCallback((): void => {
    finish();
    setIndex(null);
  }, []);

  const go = useCallback(
    (delta: number): void => {
      setIndex((current) => {
        if (current === null) return null;
        const next = current + delta;
        if (next < 0) return 0;
        if (next >= STEPS.length) {
          finish();
          return null;
        }
        return next;
      });
    },
    [],
  );

  useEffect(() => {
    if (index === null) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        close();
      } else if (event.key === 'ArrowRight' || event.key === 'Enter') {
        event.preventDefault();
        go(1);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        go(-1);
      }
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
  }, [index, close, go]);

  if (index === null || step === null) return null;

  const width = window.innerWidth;
  const height = window.innerHeight;
  // Each edge is padded on its own and a side flush with the window is not padded at all: a
  // panel that fills the window's height (the sidebar) is ringed on its own border, not 16 px past it.
  const hole = (() => {
    if (rect === null) return null;
    const edge = (value: number, pad: number, flush: boolean): number => (flush ? value : value + pad);
    const inset = 1;
    const left = rect.left <= 2 ? inset : edge(rect.left, -PAD, false);
    const top = rect.top <= 2 ? inset : edge(rect.top, -PAD, false);
    const right = rect.right >= width - 2 ? width - inset : edge(rect.right, PAD, false);
    const bottom = rect.bottom >= height - 2 ? height - inset : edge(rect.bottom, PAD, false);
    const tall = rect.top <= 2 && rect.bottom >= height - 2;
    return { x: left, y: top, w: (tall ? rect.right - inset : right) - left, h: bottom - top };
  })();

  /** The card sits beside the hole on the step's side, kept inside the window. */
  const CARD_W = 320;
  const CARD_H = 150;
  let left = width / 2 - CARD_W / 2;
  let top = height / 2 - CARD_H / 2;
  let arrow: 'left' | 'top' | 'bottom' | 'none' = 'none';
  if (hole !== null) {
    if (step.side === 'right') {
      left = hole.x + hole.w + 16;
      top = Math.min(Math.max(16, hole.y + Math.min(hole.h, 240) / 2 - 40), height - CARD_H - 16);
      arrow = 'left';
    } else if (step.side === 'bottom') {
      left = Math.min(Math.max(16, hole.x + hole.w / 2 - CARD_W / 2), width - CARD_W - 16);
      top = hole.y + hole.h + 16;
      arrow = 'top';
      if (top + CARD_H > height - 16) {
        top = hole.y - CARD_H - 16;
        arrow = 'bottom';
      }
    } else {
      left = Math.min(Math.max(16, hole.x + hole.w / 2 - CARD_W / 2), width - CARD_W - 16);
      top = hole.y - CARD_H - 16;
      arrow = 'bottom';
    }
    if (left + CARD_W > width - 16) left = width - CARD_W - 16;
  }
  const arrowY = hole === null ? 0 : Math.min(Math.max(20, hole.y + Math.min(hole.h, 240) / 2 - top), CARD_H - 20);
  const arrowX = hole === null ? 0 : Math.min(Math.max(20, hole.x + hole.w / 2 - left), CARD_W - 20);

  return (
    <div className="tour" data-tour-step={index} role="dialog" aria-modal="true" aria-labelledby="tour-title">
      <svg className="tour-dim" width={width} height={height} aria-hidden="true">
        <defs>
          <mask id="tour-mask">
            <rect width={width} height={height} fill="white" />
            {hole === null ? null : <rect className="tour-hole" x={hole.x} y={hole.y} width={hole.w} height={hole.h} rx={12} fill="black" />}
          </mask>
        </defs>
        <rect width={width} height={height} className="tour-veil" mask="url(#tour-mask)" />
        {hole === null ? null : <rect className="tour-ring" x={hole.x} y={hole.y} width={hole.w} height={hole.h} rx={12} />}
      </svg>
      <div className="tour-card" data-arrow={arrow} style={{ left, top, width: CARD_W, ['--arrow-y' as string]: `${arrowY}px`, ['--arrow-x' as string]: `${arrowX}px` }} key={index}>
        <h2 className="tour-title" id="tour-title">
          {step.title}
        </h2>
        <p className="tour-line">{step.line}</p>
        <div className="tour-actions">
          <button type="button" className="tour-skip" data-tour-skip onClick={close}>
            Skip tour
          </button>
          <span className="tour-nav">
            <span className="tour-count">
              {index + 1} of {STEPS.length}
            </span>
            {index === 0 ? null : (
              <button type="button" className="tour-back" onClick={() => go(-1)}>
                Back
              </button>
            )}
            <button type="button" className="tour-next" data-tour-next onClick={() => go(1)} autoFocus>
              {index === STEPS.length - 1 ? 'Done' : 'Next'}
            </button>
          </span>
        </div>
      </div>
    </div>
  );
}
