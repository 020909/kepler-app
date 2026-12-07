import { useEffect, useRef, useState, type JSX } from 'react';
import { X } from 'lucide-react';
import type { EpisodeSignal } from '../../../main/data/quality.ts';
import type { InspectEpisode } from '../../../main/inspect/episode.ts';
import { refusalSentence } from '../../../shared/refusal.ts';
import { InspectStation, type InspectEpisode as StationEpisode } from '@renderer/stations/inspect/InspectStation';
import { NearestDemos } from '@renderer/stations/inspect/NearestDemos';
import { resetTime } from '@renderer/stations/inspect/timeline';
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
  /** A ROS 2 / HDF5 / RLDS / Zarr episode read through the format-neutral signal reader. */
  const [recorded, setRecorded] = useState<EpisodeSignal | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);

  /** A door opens at frame zero, never at the frame a previous episode was left on. */
  useEffect(() => {
    resetTime();
  }, [root, episode]);

  useEffect(() => {
    if (typeof bridge?.inspectEpisode !== 'function') {
      setNote('This window cannot inspect an episode.');
      return;
    }
    let live = true;
    setAnswer(null);
    setRecorded(null);
    setNote(null);
    void bridge
      .inspectEpisode({ root, episode })
      .then((next) => {
        if (live) setAnswer(next);
      })
      .catch(async (error: unknown) => {
        // Not a LeRobot index: ask the format-neutral reader the plot already uses, so a ROS 2
        // recording opens on its own camera frame and joints rather than an unreadable dialog.
        const signal = typeof bridge.dataEpisode === 'function' ? await bridge.dataEpisode({ root, episode }).catch(() => null) : null;
        if (!live) return;
        if (signal !== null && signal.timestamps.length > 0) setRecorded(signal);
        else setNote(refusalSentence(error));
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
    answer !== null
      ? {
          id: `episode-${String(answer.episode)}`,
          indices: answer.indices,
          ...(answer.arrivalsMs.length === 0 ? {} : { arrivalsMs: answer.arrivalsMs }),
          ...(answer.nominalFps > 0 ? { nominalMs: 1000 / answer.nominalFps } : {}),
          ...(answer.cameras.length === 0 ? {} : { cameras: answer.cameras.map((camera) => camera.key) }),
        }
      : recorded === null
        ? null
        : {
            id: `episode-${String(episode)}`,
            indices: recorded.timestamps.map((_unused, index) => index),
            arrivalsMs: recorded.timestamps.map((at) => at * 1000),
            ...(recorded.timestamps.length > 1
              ? { nominalMs: ((recorded.timestamps[recorded.timestamps.length - 1]! - recorded.timestamps[0]!) / (recorded.timestamps.length - 1)) * 1000 }
              : {}),
          };
  const recordedFps =
    recorded === null || recorded.timestamps.length < 2
      ? 0
      : (recorded.timestamps.length - 1) / Math.max(1e-6, recorded.timestamps[recorded.timestamps.length - 1]! - recorded.timestamps[0]!);
  const sentence = answer !== null
    ? answer.sentence
    : recorded === null
      ? ''
      : `Episode ${String(episode)}: ${String(recorded.timestamps.length)} sampled rows over ${(recorded.timestamps[recorded.timestamps.length - 1]! - recorded.timestamps[0]!).toFixed(1)} s; the camera frame and joint columns follow the cursor.`;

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
        {stationEpisode === null ? (
          note === null ? <p className="data-none">Reading episode {episode}…</p> : null
        ) : (
          <>
            <p className="data-none" data-inspect-sentence="">{sentence}</p>
            <div data-inspect-episode={episode} className="inspect-door-body">
              <InspectStation
                episode={stationEpisode}
                root={root}
                episodeNumber={episode}
                fps={answer?.nominalFps ?? recordedFps}
                frames={answer?.frames ?? stationEpisode.indices.length}
                {...(answer === null ? { codebaseVersion: 'recording' } : { codebaseVersion: answer.codebaseVersion })}
                onOpenDataset={onClose}
              />
            </div>
            {answer === null ? null : <NearestDemos root={root} episode={answer.episode} codebaseVersion={answer.codebaseVersion} />}
          </>
        )}
      </div>
    </div>
  );
}
