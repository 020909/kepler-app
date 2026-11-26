import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import type { RigStartDistribution, RigState } from '../../../../main/rig/agent';
import type { RigRecord } from '../../../../shared/rig';
import { refusalSentence } from '../../../../shared/refusal';
import { cameraCountLine, policyInsetLine, stripHealth, type FrameSample } from './capture-health';
import { Teleprompter } from './Teleprompter';
import { WristGate } from './WristGate';
import type { JointSample } from './wrist-gate';

/** The rig's camera, as the record describes it. */
interface Camera {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
}

/** The ring the simulator keeps; the strip states it rather than counting the folder itself. */
const RING = 12;
/**
 * How often the strip asks the rig for a frame: the camera's own rate, within bounds.
 *
 * Asking faster than the camera makes frames adds load for nothing, and asking slower than it makes
 * frames is the strip reading at half the rate the record declares — which the badge would then
 * report honestly as a slow camera when it is a slow strip. So the interval comes from the camera,
 * floored so a fast camera cannot flood the bridge and capped so a slow one still shows something.
 */
function pollMs(fps: number | null): number {
  if (fps === null || !Number.isFinite(fps) || fps <= 0) return 200;
  return Math.min(500, Math.max(50, Math.round(1000 / fps)));
}

/**
 * The live capture strip: what the cameras see during a take, and what the policy will receive.
 *
 * The frames are the rig's own, written by the process that owns the control loop and read here by
 * path through the media protocol, so the picture and the numbers beside it come from one place.
 * The badge is the strip's argument: `0 dropped · buffer 12 · skew 40 ms · 5.0 Hz of 10` is a camera
 * that is arriving at half the rate it declared, and no other surface in the field can say that
 * while the take is still running.
 *
 * **What it will not say.** A simulated camera has no bus and no exposure to hold, and the strip
 * says so in words rather than printing a zero for a measurement nobody made. A rig with one camera
 * shows one tile and says out loud that the strip shows what the rig has.
 */
export function CaptureStrip({
  record,
  simulation,
  startDistribution = null,
}: {
  readonly record: RigRecord | null;
  readonly simulation: boolean;
  /** Where takes begin on this rig, measured at connect, so the gate can judge this take's start. */
  readonly startDistribution?: RigStartDistribution | null;
}): JSX.Element {
  const cameras = useMemo<readonly Camera[]>(
    () =>
      (record?.device.cameras ?? []).map((camera) => ({
        id: camera.id,
        width: camera.width,
        height: camera.height,
        fps: camera.fps,
      })),
    [record],
  );
  const [samples, setSamples] = useState<readonly FrameSample[]>([]);
  const [joints, setJoints] = useState<readonly JointSample[]>([]);
  const [state, setState] = useState<RigState | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const interval = pollMs(cameras[0]?.fps ?? null);
  // The gate judges frame gaps against the camera's declared interval, not against the strip's poll,
  // because a strip that polls slowly is not a camera that skipped a beat.
  const declaredIntervalMs = (cameras[0]?.fps ?? 0) > 0 ? 1000 / (cameras[0]?.fps ?? 1) : null;
  const directory = useRef<string | null>(null);

  const stop = useCallback(() => {
    directory.current = null;
    setLive(false);
  }, []);

  const start = useCallback(async () => {
    const bridge = window.kepler;
    if (bridge?.rigWatch === undefined || bridge.rigFrame === undefined) {
      setRefusal('this window has no bridge to the rig');
      return;
    }
    try {
      const folder = await bridge.rigWatch();
      directory.current = folder;
      setRefusal(null);
      setLive(true);
      setSamples([]);
      setJoints([]);
    } catch (error) {
      setRefusal(refusalSentence(error));
    }
  }, []);

  useEffect(() => {
    if (!live) return undefined;
    let cancelled = false;
    const tick = async () => {
      const bridge = window.kepler;
      const folder = directory.current;
      if (bridge === undefined || folder === null) return;
      const [frame, snapshot] = await Promise.all([
        bridge.rigFrame(folder),
        bridge.rigState === undefined ? Promise.resolve(null) : bridge.rigState(),
      ]);
      if (cancelled) return;
      if (!frame.ok) {
        setRefusal(frame.refusal);
        stop();
        return;
      }
      const seenAt = performance.now();
      if (snapshot !== null && snapshot.ok) {
        setState(snapshot.value);
        // The joint stream is kept beside the frames so the gate can judge both, and it carries the
        // arrival clock rather than the rig's so the two are compared on the clock they share.
        setJoints((held) => [...held, { at: seenAt, q: snapshot.value.joints }].slice(-64));
      }
      setSamples((held) => {
        const next = [
          ...held,
          { index: frame.value.index, madeAt: frame.value.at, seenAt: performance.now(), path: frame.value.path },
        ];
        return next.slice(-16);
      });
    };
    void tick();
    const timer = setInterval(() => void tick(), interval);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [live, stop, interval]);

  const health = stripHealth({
    samples,
    produced: state?.framesProduced ?? 0,
    dropped: state?.framesDropped ?? 0,
    bufferDepth: Math.min(RING, samples.length + (state === null ? 0 : Math.max(0, state.framesProduced - samples.length))),
    measuredFps: cameras[0]?.fps ?? null,
    simulation,
  });
  const newest = samples[samples.length - 1] ?? null;
  const camera = cameras[0] ?? null;

  return (
    <div className="strip-capture" data-capture-strip={newest === null ? 'idle' : 'live'}>
      {/* The card sits at the top of the capture surface: what this take is for, and what to change
          next, read beside the frames rather than remembered from a file. */}
      <Teleprompter episode={state?.episode ?? 0} />
      <div className="capture-head">
        <p className="capture-count mono" data-capture-count>
          {cameras.length === 0 ? 'no camera on this rig' : cameraCountLine(cameras.length)}
        </p>
        <button type="button" className="capture-toggle" onClick={() => void (live ? Promise.resolve(stop()) : start())} data-capture-toggle>
          {live ? 'stop the strip' : 'start the strip'}
        </button>
      </div>

      {refusal === null ? null : (
        <p className="capture-refusal" role="alert" data-capture-refusal>
          {refusal}
        </p>
      )}

      {cameras.length === 0 ? null : (
        <div className="capture-tiles">
          <figure className="capture-tile" data-capture-tile={camera?.id ?? 'none'}>
            {newest === null ? (
              <div className="capture-frame capture-frame-empty mono">
                <span>{live ? 'waiting for the first frame' : 'the strip is not running'}</span>
              </div>
            ) : (
              <img
                className="capture-frame"
                alt={`the ${camera?.id ?? 'rig'} camera, as the rig wrote it`}
                src={`kepler-media://local${newest.path}?i=${newest.index}`}
                data-capture-frame={newest.index}
              />
            )}
            <figcaption className="capture-badge mono" data-capture-badge>
              {camera?.id ?? 'camera'} · {health.badge}
            </figcaption>
            <figcaption className="capture-bus" data-capture-bus>
              {health.busReading}
            </figcaption>
          </figure>

          <figure className="capture-inset">
            {newest === null ? (
              <div className="capture-inset-frame capture-frame-empty mono">160x120</div>
            ) : (
              <img
                className="capture-inset-frame"
                alt="the framing the policy receives"
                src={`kepler-media://local${newest.path}?i=${newest.index}`}
                data-capture-inset={newest.index}
              />
            )}
            <figcaption className="capture-inset-line mono" data-capture-policy>
              {policyInsetLine({
                width: camera?.width ?? 0,
                height: camera?.height ?? 0,
                fps: camera?.fps ?? 0,
                sourceWidth: 680,
              })}
            </figcaption>
          </figure>
        </div>
      )}

      <WristGate
        buffer={{ frames: samples, joints, coverage: state?.coverage ?? null, succeeded: state?.succeeded ?? null }}
        record={record}
        intervalMs={declaredIntervalMs}
        startDistribution={startDistribution}
        now={Date.now()}
      />

      <p className="capture-sentence" data-capture-sentence>
        {simulation
          ? 'simulated: these frames come from the environment the control loop is stepping, not from a camera on an arm'
          : 'the frames are the camera’s own, read by path while the take runs'}
      </p>
    </div>
  );
}
