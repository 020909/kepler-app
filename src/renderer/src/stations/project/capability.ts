/**
 * The capability report for a project: four rows, each with what was measured and where from.
 *
 * The product's first claim is that a stranger can point it at their own folder and get a truthful
 * answer about what can be checked there. That answer is four questions — is there a robot, is
 * there a dataset, are there runs to compare, and did the physics checks run — and each one is
 * either measured (with the file it was measured from), unknown (with the file that would settle
 * it) or refused (with the reason).
 *
 * The rows are computed here rather than in the surface, so a test can hold the rules and the
 * surface only has to draw what it is given.
 */
export type CapabilityState = 'measured' | 'unknown' | 'refused';

export interface CapabilityEvidence {
  readonly label: string;
  readonly state: CapabilityState;
  readonly sentence: string;
  /** The file, folder or check the claim rests on. Always present: a claim without a source is a guess. */
  readonly source: string;
}

export interface ProjectFacts {
  /** Files the folder holds, as the workspace scan saw them. */
  readonly files?: readonly string[];
  /** Whether a robot description was read, and from which file. */
  readonly robot?: { readonly id: string; readonly joints: number; readonly source: string } | null;
  /** Whether a dataset was read, and from where. */
  readonly dataset?: { readonly episodes: number; readonly source: string } | null;
  /** How many evaluations the record holds. */
  readonly evaluations?: number;
  /** The findings a physics scan produced, and how many rules ran. */
  readonly checks?: { readonly findings: number; readonly rules: number; readonly source: string } | null;
  /** The folder Kepler is pointed at. Null when nothing is open. */
  readonly root?: string | null;
}

const NOTHING_OPEN: readonly CapabilityEvidence[] = [
  { label: 'Robot', state: 'unknown', sentence: 'No folder is open, so there is no robot description to read.', source: 'open a folder' },
  { label: 'Dataset', state: 'unknown', sentence: 'No folder is open, so there is no dataset to count.', source: 'open a folder' },
  { label: 'Runs', state: 'unknown', sentence: 'No folder is open, so there are no evaluations to compare.', source: 'open a folder' },
  { label: 'Physics checks', state: 'unknown', sentence: 'The checks read a robot and a world; neither is open.', source: 'open a folder' },
];

/** The four rows, in the order the surface prints them. */
export function capabilityRows(facts: ProjectFacts): readonly CapabilityEvidence[] {
  if (facts.root === null || facts.root === undefined) return NOTHING_OPEN;

  const robot: CapabilityEvidence =
    facts.robot === null || facts.robot === undefined
      ? {
          label: 'Robot',
          state: 'unknown',
          sentence: 'No URDF or MJCF was found in this folder, so joints, limits and conventions cannot be read.',
          source: 'robot.urdf / *.xml',
        }
      : {
          label: 'Robot',
          state: 'measured',
          sentence: `One embodiment with ${facts.robot.joints} joints, read statically.`,
          source: facts.robot.source,
        };

  const dataset: CapabilityEvidence =
    facts.dataset === null || facts.dataset === undefined
      ? {
          label: 'Dataset',
          state: 'unknown',
          sentence: 'No LeRobot v3 dataset was found, so there are no episodes to list or count.',
          source: 'meta/info.json',
        }
      : {
          label: 'Dataset',
          state: 'measured',
          sentence: `${facts.dataset.episodes} episode${facts.dataset.episodes === 1 ? '' : 's'} read from the dataset index.`,
          source: facts.dataset.source,
        };

  const evaluations = facts.evaluations ?? 0;
  const runs: CapabilityEvidence =
    evaluations === 0
      ? {
          label: 'Runs',
          state: 'unknown',
          sentence: 'No evaluation is in this folder, so a paired comparison has nothing on either side.',
          source: 'eval/',
        }
      : {
          label: 'Runs',
          state: evaluations >= 2 ? 'measured' : 'unknown',
          sentence: evaluations >= 2 ? `${evaluations} evaluations, which is enough for a pair if two share a seed range.` : 'One evaluation, so there is no second arm to compare it with.',
          source: 'eval/',
        };

  const checks: CapabilityEvidence =
    facts.checks === null || facts.checks === undefined
      ? {
          label: 'Physics checks',
          state: 'refused',
          sentence: 'The checks need a robot description; there is none to check in this folder.',
          source: 'checks.json',
        }
      : {
          label: 'Physics checks',
          state: 'measured',
          sentence: `${facts.checks.rules} rules ran and ${facts.checks.findings} finding${facts.checks.findings === 1 ? '' : 's'} came back.`,
          source: facts.checks.source,
        };

  return [robot, dataset, runs, checks];
}

/** The rows that are not measured, which is what the surface has to be honest about. */
export function unknownsOf(rows: readonly CapabilityEvidence[]): readonly CapabilityEvidence[] {
  return rows.filter((row) => row.state !== 'measured');
}

/** What the one rescan would re-read, in the order it reads it. */
export const RESCAN_STEPS: readonly string[] = ['the folder', 'the robot description', 'the dataset index', 'the evaluations'];
