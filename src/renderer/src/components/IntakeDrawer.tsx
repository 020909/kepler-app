import { useEffect, useRef, useState, type JSX } from 'react';
import { useKeplerStore } from '@renderer/state/store';
import {
  INTAKE_STEPS,
  cardLine,
  checksLine,
  countLine,
  formatName,
  progressLine,
  type IntakeDetection,
  type IntakeProgress,
  type IntakeReport,
} from '../../../shared/intake';
import type { EnvProgress } from '../../../shared/environment';
import { refusalSentence } from '../../../shared/refusal';
import './intake.css';

/** What the drawer can say when the build it is running in exposes no ladder at all. */
const NO_LADDER = 'this build exposes no intake ladder, so no foreign folder can be read';

/**
 * The intake ladder (spec 3.2): a foreign corpus in, the take table the gates already read out.
 *
 * The card is the deliverable and its shape is the argument: the format and the files that decided
 * it, every field that was mapped, and every hole **on the list rather than behind a disclosure**.
 * A conversion whose losses are one click away reads as a clean import, and that is the failure this
 * surface exists to prevent — the whole reason a lab trusts a port is that it says what it guessed.
 *
 * The progress line is the same one every other ingest draws, because a person who has watched the
 * first launch read a machine has already learned how to read this.
 */
export function IntakeDrawer(): JSX.Element | null {
  const open = useKeplerStore((state) => state.intakeOpen);
  const setOpen = useKeplerStore((state) => state.setIntakeOpen);
  const datasetRoot = useKeplerStore((state) => (state.dataset.status === 'ready' ? state.dataset.index.root : null));

  const [folder, setFolder] = useState('');
  const [progress, setProgress] = useState<readonly IntakeProgress[]>(INTAKE_STEPS);
  const [detection, setDetection] = useState<IntakeDetection | null>(null);
  const [report, setReport] = useState<IntakeReport | null>(null);
  const [absence, setAbsence] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [buildLines, setBuildLines] = useState<readonly string[]>([]);
  const [building, setBuilding] = useState(false);

  /**
   * The folder a conversion last read. It is a ref because the progress listener is installed once
   * per opening and must not hold the render that installed it — the rule that came out of the
   * palette closing on a stale phase applies to every listener on this build.
   */
  const reading = useRef<string | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    setFolder(datasetRoot ?? '');
    setProgress(INTAKE_STEPS);
    setDetection(null);
    setReport(null);
    setAbsence(null);
    setBuildLines([]);
    setBuilding(false);
    reading.current = null;
    return undefined;
  }, [open, datasetRoot]);

  useEffect(() => {
    if (!open) return undefined;
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (bridge?.onIntakeProgress === undefined) return undefined;
    return bridge.onIntakeProgress((next) => {
      if (reading.current === null) return;
      setProgress(next);
    });
  }, [open]);

  if (!open) return null;

  const bridge = typeof window === 'undefined' ? undefined : window.kepler;
  const canRead = bridge?.intakeConvert !== undefined && bridge.intakeDetect !== undefined;

  const detect = async (path: string): Promise<void> => {
    if (path.trim() === '') {
      setAbsence('name a folder to read, or choose one');
      return;
    }
    if (bridge?.intakeDetect === undefined) {
      setAbsence(NO_LADDER);
      return;
    }
    setAbsence(null);
    setReport(null);
    try {
      setDetection(await bridge.intakeDetect(path.trim()));
    } catch (error) {
      setDetection(null);
      setAbsence(refusalSentence(error));
    }
  };

  const convert = async (): Promise<void> => {
    const path = folder.trim();
    if (path === '') {
      setAbsence('name a folder to read, or choose one');
      return;
    }
    if (bridge?.intakeConvert === undefined) {
      setAbsence(NO_LADDER);
      return;
    }
    setRunning(true);
    setAbsence(null);
    setReport(null);
    reading.current = path;
    try {
      const answer = await bridge.intakeConvert({ root: path });
      setReport(answer);
      setDetection(answer.detection);
      setProgress(progressOf(answer));
    } catch (error) {
      setAbsence(refusalSentence(error));
      setProgress(INTAKE_STEPS);
    } finally {
      reading.current = null;
      setRunning(false);
    }
  };

  const build = async (): Promise<void> => {
    if (bridge?.envBuild === undefined) {
      setAbsence('this build exposes no environment build, so the interpreter the ALOHA reader needs cannot be made here');
      return;
    }
    setBuilding(true);
    setBuildLines([]);
    const stop =
      bridge.onEnvProgress === undefined
        ? undefined
        : bridge.onEnvProgress((line: EnvProgress) => {
            setBuildLines((lines) => [...lines, line.kind === 'done' ? `built ${line.python}` : line.kind === 'failed' ? line.reason : line.text]);
          });
    try {
      await bridge.envBuild();
      await convert();
    } catch (error) {
      setAbsence(refusalSentence(error));
    } finally {
      stop?.();
      setBuilding(false);
    }
  };

  const openTakes = (): void => {
    if (report?.destination === null || report?.destination === undefined) return;
    const store = useKeplerStore.getState();
    setOpen(false);
    store.setStation('visualise');
    void store.openDataset(report.destination);
  };

  return (
    <div className="intake-scrim" role="dialog" aria-modal="true" aria-label="Read a foreign corpus">
      <section className="intake" data-intake={report === null ? 'idle' : report.refusal === null ? 'converted' : 'refused'}>
        <div className="intake-head">
          <p className="intake-title">Read a foreign corpus</p>
          <p className="intake-summary mono" data-intake-summary>
            {absence ?? (running ? progressLine(progress) : report === null ? 'nothing has been read yet' : cardLine(report))}
          </p>
          <button type="button" className="intake-close" onClick={() => setOpen(false)} aria-label="Close the intake ladder">
            Esc
          </button>
        </div>

        <div className="intake-controls">
          <input
            className="intake-folder mono"
            data-intake-folder
            aria-label="The folder to read"
            placeholder="/path/to/a/foreign/corpus"
            value={folder}
            onChange={(event) => setFolder(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void detect(folder);
            }}
          />
          <button
            type="button"
            className="intake-button"
            data-intake-choose
            onClick={() => {
              const choose = bridge?.openFolder;
              if (choose === undefined) {
                setAbsence('this build exposes no folder dialog');
                return;
              }
              void choose().then((chosen) => {
                if (chosen === null) return;
                setFolder(chosen);
                void detect(chosen);
              });
            }}
          >
            choose…
          </button>
          <button type="button" className="intake-button" data-intake-detect onClick={() => void detect(folder)} disabled={running}>
            what is it
          </button>
          <button type="button" className="intake-button intake-read" data-intake-convert onClick={() => void convert()} disabled={running || !canRead}>
            {running ? 'reading…' : 'read it into takes'}
          </button>
        </div>

        {detection === null ? null : (
          <p className="intake-line mono" data-intake-detect-line data-format={detection.format}>
            {`${formatName(detection.format)} · ${detection.evidence}`}
          </p>
        )}
        {detection === null || detection.also.length === 0 ? null : (
          <p className="intake-line mono" data-intake-also>
            {`also on disk, and not taken: ${detection.also.join(' · ')}`}
          </p>
        )}

        <ol className="intake-progress" aria-label="The ladder's steps">
          {progress.map((step) => (
            <li key={step.step} className="intake-step mono" data-step={step.step} data-state={step.state}>
              {step.detail === null ? step.label : `${step.label} · ${step.detail}`}
            </li>
          ))}
        </ol>

        {report !== null && report.refusal !== null ? (
          <div className="intake-refusal" data-intake-refusal>
            <p className="intake-line">{report.refusal}</p>
            {report.refusal.includes('environment') && bridge?.envBuild !== undefined ? (
              <button type="button" className="intake-button intake-read" data-intake-build-env onClick={() => void build()} disabled={building}>
                {building ? 'building the environment…' : 'build the environment'}
              </button>
            ) : null}
            {buildLines.length === 0 ? null : (
              <ol className="intake-env" aria-label="The environment build">
                {buildLines.map((line, at) => (
                  <li key={`${at}-${line}`} className="intake-line mono">
                    {line}
                  </li>
                ))}
              </ol>
            )}
          </div>
        ) : null}

        {report === null || !report.converted ? null : (
          <div className="intake-card" data-intake-card>
            <p className="intake-counts mono" data-intake-counts>
              {countLine(report)}
            </p>

            <div className="intake-block">
              <p className="intake-head-s mono">{`episodes · ${report.episodes.length}`}</p>
              <ol className="intake-list">
                {report.episodes.map((episode) => (
                  <li key={episode.episode} className="intake-line mono" data-intake-episode={episode.episode}>
                    {`${episode.source} · ${episode.frames} frames${episode.task === null ? ' · no task' : ` · ${episode.task}`}`}
                  </li>
                ))}
              </ol>
            </div>

            <div className="intake-block">
              <p className="intake-head-s mono">{`fields mapped · ${report.fields.length}`}</p>
              <ol className="intake-list">
                {report.fields.map((field) => (
                  <li key={`${field.field}-${field.source}`} className="intake-line mono" data-intake-field={field.field}>
                    {`${field.field} ← ${field.source}`}
                  </li>
                ))}
              </ol>
            </div>

            <div className="intake-block" data-intake-holes={report.holes.length}>
              <p className="intake-head-s mono">{`holes · ${report.holes.length}`}</p>
              {report.holes.length === 0 ? (
                <p className="intake-line mono" data-intake-hole="none">
                  nothing was missing: every channel this format carries was reconstructed
                </p>
              ) : (
                <ol className="intake-list">
                  {report.holes.map((hole) => (
                    <li key={hole.name} className="intake-line intake-hole" data-intake-hole={hole.name}>
                      {`${hole.name}: ${hole.sentence}`}
                    </li>
                  ))}
                </ol>
              )}
            </div>

            <div className="intake-block" data-intake-ignored={report.ignored.length}>
              <p className="intake-head-s mono">{`read around · ${report.ignored.length}`}</p>
              {report.ignored.length === 0 ? (
                <p className="intake-line mono">nothing in the folder was read around</p>
              ) : (
                <ol className="intake-list">
                  {report.ignored.map((entry) => (
                    <li key={entry.name} className="intake-line mono" data-intake-ignored-entry={entry.name}>
                      {`${entry.name} · ${entry.reason}`}
                    </li>
                  ))}
                </ol>
              )}
            </div>

            {report.checks === null ? null : (
              <div className="intake-block" data-intake-checks={report.checks.total}>
                <p className="intake-head-s mono">the six checks</p>
                <p className="intake-line mono" data-intake-checks-line>
                  {checksLine(report.checks)}
                </p>
                <ol className="intake-list">
                  {report.checks.first.map((flag) => (
                    <li key={`${flag.kind}-${flag.episode}-${flag.frame}-${flag.detail}`} className="intake-line mono" data-intake-flag={flag.kind}>
                      {`${flag.kind}${flag.episode === null ? '' : ` · episode ${flag.episode}`}${flag.frame === null ? '' : ` frame ${flag.frame}`} · ${flag.detail}`}
                    </li>
                  ))}
                </ol>
              </div>
            )}

            <div className="intake-foot">
              <p className="intake-line mono" data-intake-destination>
                {report.destination === null ? 'nothing was written' : `written to ${report.destination}`}
              </p>
              {report.destination === null ? null : (
                <button type="button" className="intake-button" data-intake-open onClick={openTakes}>
                  open the take table
                </button>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

/** The steps a finished conversion went through, so the list does not sit on `reading` afterwards. */
function progressOf(report: IntakeReport): IntakeProgress[] {
  return INTAKE_STEPS.map((step) => ({ ...step, state: report.converted ? 'done' : 'skipped' }));
}
