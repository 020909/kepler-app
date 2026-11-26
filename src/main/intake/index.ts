/**
 * The ladder, from a folder a person chose to a take table the gates can run on.
 *
 * Each rung is one function over one format, and the ladder's own job is small on purpose: decide,
 * read, write, audit, and keep the provenance from all four in one report. That is what makes the
 * card honest — the format it names is the format the reader was called for, the fields it lists are
 * the columns the writer wrote, and the holes are the ones the reader recorded rather than a second
 * guess made by the surface.
 *
 * A refusal is a finished rung, not an error. The report carries it in the same shape a conversion
 * carries its takes, so the surface renders one card whether the ladder converted something or
 * named what is missing.
 */
import type { IntakeProgress, IntakeReport, IntakeRequest } from '../../shared/intake.ts';
import { INTAKE_STEPS, INTAKE_VERSION } from '../../shared/intake.ts';
import { detectIntake } from './detect.ts';
import { readRosbag2 } from './rosbag.ts';
import { readDroid } from './droid.ts';
import { readUmi } from './umi.ts';
import { readAloha, type InterpreterRunner } from './aloha.ts';
import { emptyDraft, runChecks, writeCorpus, type Draft } from './corpus.ts';

export { detectIntake } from './detect.ts';

export interface ConvertOptions extends IntakeRequest {
  /** The application's data directory: where the provisioned interpreter lives. */
  readonly userData: string;
  readonly report?: (progress: readonly IntakeProgress[]) => void;
  /** Injected by a test so the ALOHA rung needs no interpreter with h5py. */
  readonly run?: InterpreterRunner;
  readonly budgetMs?: number;
}

type StepRecorder = (step: IntakeProgress['step'], state: IntakeProgress['state'], detail?: string | null) => void;

function reporter(report: ((progress: readonly IntakeProgress[]) => void) | undefined): StepRecorder {
  const progress: IntakeProgress[] = INTAKE_STEPS.map((step) => ({ ...step }));
  return (step, state, detail = null) => {
    const at = progress.findIndex((entry) => entry.step === step);
    if (at >= 0) progress[at] = { ...progress[at]!, state, detail };
    report?.([...progress]);
  };
}

async function readFormat(format: Draft['format'], options: ConvertOptions): Promise<Draft> {
  switch (format) {
    case 'rosbag2':
      return readRosbag2(options.root);
    case 'droid':
      return readDroid(options.root);
    case 'umi':
      return readUmi(options.root);
    case 'aloha':
      return readAloha({ root: options.root, userData: options.userData, ...(options.run ? { run: options.run } : {}) });
    default:
      return emptyDraft(format, `this is ${format}, and the ladder has no reader for it`);
  }
}

export async function convertIntake(options: ConvertOptions): Promise<IntakeReport> {
  const set = reporter(options.report);
  set('detect', 'reading');

  const detection = await detectIntake(options.root);
  set('detect', 'done', detection.evidence);

  const base: Omit<IntakeReport, 'converted' | 'destination' | 'filesRead' | 'episodes' | 'frames' | 'fields' | 'holes' | 'ignored' | 'refusal' | 'checks'> = {
    version: INTAKE_VERSION,
    root: detection.root,
    format: detection.format,
    detection,
  };

  const refused = (refusal: string): IntakeReport => {
    set('read', 'skipped', refusal);
    set('write', 'skipped');
    set('audit', 'skipped');
    return {
      ...base,
      converted: false,
      destination: null,
      filesRead: [],
      episodes: [],
      frames: 0,
      fields: [],
      holes: [],
      ignored: [],
      refusal,
      checks: null,
    };
  };

  if (detection.native) {
    return refused('this is LeRobot v3, the native format: the ladder reports it and converts nothing, because the reader already reads it');
  }
  if (detection.refusal !== null) return refused(detection.refusal);
  if (detection.format === 'unknown') return refused(detection.evidence);

  set('read', 'reading', detection.format);
  const draft = await readFormat(detection.format, options);
  set('read', 'done', `${draft.filesRead.length} ${draft.filesRead.length === 1 ? 'file' : 'files'}`);

  if (draft.refusal !== null) return refused(draft.refusal);
  if (draft.episodes.length === 0) return refused(`${detection.evidence} was read and produced no episode, so there is nothing to write`);

  set('write', 'reading', `${draft.episodes.length} ${draft.episodes.length === 1 ? 'episode' : 'episodes'}`);
  const written = await writeCorpus(options.root, draft);
  set('write', 'done', written.destination);

  set('audit', 'reading');
  const checks = await runChecks(written.destination, options.budgetMs ?? 5000);
  set('audit', 'done', `${checks.total} ${checks.total === 1 ? 'flag' : 'flags'}`);

  const frames = draft.episodes.reduce((total, episode) => total + episode.stamps.length, 0);
  return {
    ...base,
    converted: true,
    destination: written.destination,
    filesRead: draft.filesRead,
    episodes: draft.episodes.map((episode, ordinal) => ({
      episode: ordinal,
      source: episode.source,
      frames: episode.stamps.length,
      task: episode.task,
    })),
    frames,
    fields: draft.fields,
    holes: draft.holes,
    ignored: draft.ignored,
    refusal: null,
    checks,
  };
}
