import { useEffect, useMemo, useState, type JSX } from 'react';
import { millimetres, type Reconstruction } from '../../../../shared/reconstruction.ts';
import { refusalSentence } from '../../../../shared/refusal.ts';
import { useKeplerStore } from '@renderer/state/store';
import { reconstructionOf } from './reconstruct';

export interface ReconstructionPanelProps {
  /** The dataset folder whose recording is replayed. */
  readonly root: string | null;
}

/**
 * The reconstruction, labelled, beside the playback it must never be mistaken for.
 *
 * Playback draws a recording's own frames, arms and numbers. This is a *model* of the same episode:
 * the arm's published joint tree is driven by the commanded stream, and the first frame where it
 * parts from the recorded joints by more than the tolerance is where the two stop agreeing. The
 * header says which of the two this is and carries the tick, so a screenshot of this panel cannot be
 * read as a recording of a robot that moved — the failure the whole row exists to prevent.
 *
 * The strip is one mark per frame at its own timestamp, with no interpolation: a frame the recording
 * does not hold is a gap in the strip, not a value drawn through it. The divergence is a scrub target
 * because the number that matters is the frame it happened on, and a reader who cannot get to that
 * frame has been told a fact they cannot check.
 */
export function ReconstructionPanel({ root }: ReconstructionPanelProps): JSX.Element | null {
  const episode = useKeplerStore((state) => state.selection?.episodeIndex ?? null);
  const [reconstruction, setReconstruction] = useState<Reconstruction | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [cursor, setCursor] = useState<number | null>(null);

  useEffect(() => {
    setReconstruction(null);
    setRefusal(null);
    setCursor(null);
    if (root === null) return;
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (typeof bridge?.reconstructRead !== 'function') {
      setRefusal('this build exposes no reconstruction channel, so no commanded stream is replayed');
      return;
    }
    let cancelled = false;
    void bridge
      .reconstructRead({ root, ...(episode === null ? {} : { episode }) })
      .then((read) => {
        if (cancelled) return;
        if (read.streams === null) {
          setRefusal(read.refusal ?? 'the recording holds no streams to replay');
          return;
        }
        const view = reconstructionOf(read.streams);
        setReconstruction(view.reconstruction);
        setRefusal(view.refusal);
      })
      .catch((error: unknown) => {
        if (!cancelled) setRefusal(refusalSentence(error));
      });
    return () => {
      cancelled = true;
    };
  }, [root, episode]);

  const at = useMemo(() => {
    if (reconstruction === null || cursor === null) return null;
    return reconstruction.ticks[cursor] ?? null;
  }, [reconstruction, cursor]);

  if (root === null) return null;
  if (refusal !== null) {
    return (
      <section className="reconstruct" aria-label="Reconstruction">
        <p className="reconstruct-refusal mono" data-reconstruct-refusal>
          {refusal}
        </p>
      </section>
    );
  }
  if (reconstruction === null) {
    return (
      <section className="reconstruct" aria-label="Reconstruction">
        <p className="reconstruct-note mono">replaying the commanded stream through the arm model…</p>
      </section>
    );
  }

  const widest = Math.max(reconstruction.tolerance, reconstruction.widest.separation);
  const diverged = reconstruction.diverged;

  return (
    <section
      className="reconstruct"
      aria-label="Reconstruction"
      data-reconstruct={diverged === null ? 'within' : 'diverged'}
      data-tolerance={reconstruction.tolerance}
    >
      <header className="reconstruct-head">
        <p className="reconstruct-line mono" data-reconstruct-sentence>
          {reconstruction.sentence}
        </p>
        <p className="reconstruct-kind mono">
          {`episode ${episode === null ? '0' : String(episode)} \u00b7 ${reconstruction.frames} frames at ${reconstruction.fps} fps \u00b7 kinematic`}
        </p>
      </header>

      <p className="reconstruct-note mono">
        playback shows the recorded frames; this drives the same arm model from the commanded stream and reports where the
        two stop agreeing. It is geometry, not a simulation.
      </p>

      <div
        className="reconstruct-strip"
        role="group"
        aria-label="Separation per frame"
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          if (box.width <= 0) return;
          const share = (event.clientX - box.left) / box.width;
          const index = Math.min(
            reconstruction.ticks.length - 1,
            Math.max(0, Math.round(share * (reconstruction.ticks.length - 1))),
          );
          setCursor(index);
        }}
      >
        {reconstruction.ticks.map((tick) => (
          <span
            className={tick.separation > reconstruction.tolerance ? 'reconstruct-mark is-past' : 'reconstruct-mark'}
            key={tick.frame}
            style={{ height: `${Math.max(1, (tick.separation / widest) * 100)}%` }}
            data-separation={tick.separation}
          />
        ))}
        {diverged === null ? null : (
          <span
            className="reconstruct-diverged"
            style={{ left: `${(diverged.frame / Math.max(1, reconstruction.ticks.length - 1)) * 100}%` }}
            data-diverged-frame={diverged.frame}
          />
        )}
        {at === null ? null : (
          <span
            className="reconstruct-cursor"
            style={{ left: `${(at.frame / Math.max(1, reconstruction.ticks.length - 1)) * 100}%` }}
            data-cursor-frame={at.frame}
          />
        )}
      </div>

      <div className="reconstruct-readout">
        {diverged === null ? (
          <p className="reconstruct-target mono" data-reconstruct-target="none">
            {`no frame passes ${millimetres(reconstruction.tolerance)}: the model and the recording agree for the whole take`}
          </p>
        ) : (
          <button
            type="button"
            className="reconstruct-target mono"
            data-reconstruct-target={diverged.frame}
            onClick={() => setCursor(diverged.frame)}
          >
            {`scrub to ${diverged.t.toFixed(2)}s \u00b7 frame ${diverged.frame}`}
          </button>
        )}
        {at === null ? (
          <p className="reconstruct-tick mono" data-past-tolerance={reconstruction.pastTolerance}>
            {`${reconstruction.pastTolerance} of ${reconstruction.frames} frames past ${millimetres(reconstruction.tolerance)}`}
          </p>
        ) : (
          <p className="reconstruct-tick mono" data-reconstruct-tick={at.frame}>
            {`frame ${at.frame} at ${at.t.toFixed(2)}s \u00b7 ${millimetres(at.separation)} at ${at.link} \u00b7 ${at.worst.degrees.toFixed(1)}\u00b0 on ${at.worst.joint}`}
          </p>
        )}
      </div>

      <p className="reconstruct-note mono" data-reconstruct-note>
        {reconstruction.note}
      </p>
    </section>
  );
}
