import { useEffect, useRef, useState, type JSX } from 'react';
import { X } from 'lucide-react';
import type { InspectEpisode } from '../../../main/inspect/episode.ts';
import { refusalSentence } from '../../../shared/refusal.ts';
import { InspectStation, type InspectEpisode as StationEpisode } from '@renderer/stations/inspect/InspectStation';
import { NearestDemos } from '@renderer/stations/inspect/NearestDemos';
import './inspect-door.css';

/**
 * The Inspect door (B5).
 *
 * Inspect was exported and rendered nowhere: a station-shaped surface with no way in. This is that
 * way in. A Data row or an audit row opens it with one episode, it asks the main process for that
 * episode's own indices, arrivals and camera spans, and it draws the real station in a dialog over
 * the list. Escape or Close returns to where the person was; the folder is only read.
 *
 * The index list and the arrival timings are the files' own, passed through from the main process: a
 * dropped frame is a hole in the list and a late frame is a longer step, never a smoothed line. When
 * the files record no frame indices the station says so rather than drawing a made-up sequence.
 *
 * It behaves like a dialog for the keyboard too: focus moves to Close, Tab stays inside the panel,
 * Escape closes, and the element that opened it gets focus back.
 */
export function InspectDoor({ root, episode, onClose }: { readonly root: string; readonly episode: number; readonly onClose: () => void }): JSX.Element {
  const bridge = typeof window === 'undefined' ? undefined : window.kepler;
  const [answer, setAnswer] = useState<InspectEpisode | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (typeof bridge?.inspectEpisode !== 'function') {
      setNote('This window cannot inspect an episode.');
      return;
    }
    let live = true;
    setAnswer(null);
    setNote(null);
    void bridge
      .inspectEpisode({ root, episode })
      .then((next) => {
        if (live) setAnswer(next);
      })
      .catch((error: unknown) => {
        if (live) setNote(refusalSentence(error));
      });
    return () => {
      live = false;
    };
  }, [bridge, root, episode]);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        onClose();
        return;
      }
      if (event.key !== 'Tab' || panelRef.current === null) return;
      const focusable = panelRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (focusable.length === 0) return;
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      opener?.focus();
    };
  }, [onClose]);

  const stationEpisode: StationEpisode | null =
    answer === null
      ? null
      : {
          id: `episode-${String(answer.episode)}`,
          indices: answer.indices,
          ...(answer.arrivalsMs.length === 0 ? {} : { arrivalsMs: answer.arrivalsMs }),
          ...(answer.nominalFps > 0 ? { nominalMs: 1000 / answer.nominalFps } : {}),
          ...(answer.cameras.length === 0 ? {} : { cameras: answer.cameras.map((camera) => camera.key) }),
        };

  return (
    <div className="inspect-door" data-inspect-door="" role="dialog" aria-modal="true" aria-label={`Inspect episode ${episode}`}>
      <div className="inspect-door-panel" ref={panelRef}>
        <div className="inspect-door-bar">
          <span className="inspect-door-title">{`Episode ${episode} · ${root.split('/').filter(Boolean).pop() ?? root}`}</span>
          <button ref={closeRef} type="button" className="inspect-door-close" data-inspect-close="" onClick={onClose} aria-label="Close Inspect">
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>
        {note === null ? null : (
          <p className="data-refusal" role="alert" data-inspect-error="">
            {note}
          </p>
        )}
        {answer === null ? (
          note === null ? <p className="data-none">Reading episode {episode}…</p> : null
        ) : (
          <>
            <p className="data-none" data-inspect-sentence="">{answer.sentence}</p>
            <div data-inspect-episode={answer.episode} className="inspect-door-body">
              <InspectStation episode={stationEpisode} onOpenDataset={onClose} />
            </div>
            <NearestDemos root={root} episode={answer.episode} />
          </>
        )}
      </div>
    </div>
  );
}
