/**
 * The checkpoint shelf (spec 2.10): what a run left on disk, and what each cell can do.
 *
 * The argument this surface exists for is one sentence long: **LeRobot uploads `model.safetensors`
 * and nothing else, leaving the optimizer, the random number generator, the sampler offset and
 * `train_config.json` local, so no tracker can know whether a checkpoint is resumable.** Nothing in
 * the field prunes by default either, which makes this the only thing between an engineer and a
 * full disk.
 *
 * So a cell is not a file name. It carries the step, the bytes, the age, the number of parameters
 * read from the safetensors header without loading the weights, whether the optimizer and training
 * state are beside the weights, the metric at that step when the run recorded one, and that step's
 * probe marks. Only a cell with both can offer a resume; a weights-only cell offers an export.
 */

/** One checkpoint on disk, as the shelf reads it. */
export interface ShelfCell {
  /** The step the folder or file names, or null when its name is not a step. */
  readonly step: number | null;
  readonly name: string;
  readonly path: string;
  readonly bytes: number;
  /** When the files were last written, in ISO form, so a shelf is the same on two machines. */
  readonly writtenAt: string;
  /** One of `resume` (weights, optimizer and state), `weights-only` (export), `record` (a json), `empty`. */
  readonly kind: 'resume' | 'weights-only' | 'record' | 'empty';
  /** The parameter count from the safetensors header, when there is a header to read. */
  readonly parameters: number | null;
  /** The metric this step recorded, when the run left one beside it. */
  readonly metric: number | null;
  /** Probe marks recorded at this step, in the runner's own words. */
  readonly marks: readonly string[];
  /** The config hash this checkpoint was trained under, when a config sits beside it. */
  readonly configHash: string | null;
}

export interface ShelfReport {
  readonly root: string;
  readonly cells: readonly ShelfCell[];
  /** Every byte the shelf accounts for. */
  readonly bytes: number;
  /** The budget the shelf is measured against, or null when nobody declared one. */
  readonly budgetBytes: number | null;
  readonly elapsedMs: number;
  /** Why there is no shelf, in the sentence a person reads. Null when one was read. */
  readonly absence: string | null;
}

/** What a cell can be asked to do, which is the whole point of reading the three files. */
export type ShelfAction = 'resume' | 'export' | 'delete' | 'diff';

/** The actions a cell offers, from its kind alone. A weights-only cell cannot resume. */
export function actionsFor(cell: ShelfCell): readonly ShelfAction[] {
  if (cell.kind === 'resume') return ['resume', 'export', 'delete', 'diff'];
  if (cell.kind === 'weights-only') return ['export', 'delete', 'diff'];
  if (cell.kind === 'record') return ['export', 'delete'];
  return ['delete'];
}

/**
 * Why a cell cannot do what was asked, or null when it can.
 *
 * The refusal is the product's own argument, so it names the files that are missing rather than
 * saying "not resumable": a person reading it learns which of the three a run failed to keep.
 */
export function shelfRefusal(cell: ShelfCell, action: ShelfAction): string | null {
  if (cell.kind === 'resume') return null;
  if (action === 'resume') {
    return cell.kind === 'weights-only'
      ? `${cell.name} holds weights only: the optimizer and the training state are not beside them, so a resume would restart from a different point than the run left`
      : `${cell.name} is not a checkpoint, so there is nothing to resume from`;
  }
  if (action === 'diff' && cell.kind === 'empty') {
    return `${cell.name} holds nothing to compare`;
  }
  return null;
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} kB`;
  return `${bytes} B`;
}

/** `31 checkpoints · 12.4 GB · 84 MB per step · 3 can resume`. */
export function shelfLine(report: ShelfReport): string {
  if (report.cells.length === 0) return report.absence ?? 'no checkpoint on disk';
  const resumable = report.cells.filter((cell) => cell.kind === 'resume').length;
  const perStep = report.bytes / report.cells.length;
  const parts = [
    `${report.cells.length} ${report.cells.length === 1 ? 'checkpoint' : 'checkpoints'}`,
    formatBytes(report.bytes),
    `${formatBytes(perStep)} per step`,
    resumable === 0 ? 'none can resume' : `${resumable} can resume`,
  ];
  return parts.join(' \u00b7 ');
}

/**
 * The budget sentence, which is the second half of the item: disk per step, per attempt, per
 * policy, against an enforced budget. A shelf over its budget says so with the number, because a
 * budget nobody prints is a budget nobody enforces.
 */
export function shelfBudgetLine(report: ShelfReport): string {
  if (report.budgetBytes === null) return 'no budget is declared, so nothing here is pruned for you';
  const over = report.bytes - report.budgetBytes;
  if (over > 0) {
    return `${formatBytes(report.bytes)} against a ${formatBytes(report.budgetBytes)} budget: ${formatBytes(over)} over`;
  }
  return `${formatBytes(report.bytes)} of ${formatBytes(report.budgetBytes)} budget · ${formatBytes(report.budgetBytes - report.bytes)} left`;
}

/** One cell as a line: `step 20000 · 84 MB · resumable · coverage 0.61 · 2 h old`. */
export function cellLine(cell: ShelfCell): string {
  const parts = [cell.step === null ? cell.name : `step ${cell.step}`];
  parts.push(formatBytes(cell.bytes));
  parts.push(cell.kind === 'resume' ? 'resumable' : cell.kind === 'weights-only' ? 'weights only' : cell.kind);
  if (cell.metric !== null) parts.push(`metric ${cell.metric.toFixed(2)}`);
  if (cell.parameters !== null) parts.push(`${(cell.parameters / 1e6).toFixed(1)} M parameters`);
  return parts.join(' \u00b7 ');
}

/**
 * The two cells a person selected, as a difference. Only the fields a shelf can read are compared,
 * and a difference in the config hash is the one that matters: two steps of one run that agree on
 * everything but the weights are the same experiment.
 */
export interface ShelfDifference {
  readonly same: boolean;
  readonly lines: readonly string[];
}

export function diffCells(left: ShelfCell, right: ShelfCell): ShelfDifference {
  const lines: string[] = [];
  if (left.step !== right.step) lines.push(`step ${left.step ?? '?'} \u2192 ${right.step ?? '?'}`);
  if (left.kind !== right.kind) lines.push(`${left.kind} \u2192 ${right.kind}`);
  if (left.configHash !== null && right.configHash !== null && left.configHash !== right.configHash) {
    lines.push(`config ${left.configHash.slice(0, 7)} \u2192 ${right.configHash.slice(0, 7)}`);
  }
  if (left.parameters !== null && right.parameters !== null && left.parameters !== right.parameters) {
    lines.push(`${(left.parameters / 1e6).toFixed(1)} M \u2192 ${(right.parameters / 1e6).toFixed(1)} M parameters`);
  }
  if (left.metric !== null && right.metric !== null && left.metric !== right.metric) {
    lines.push(`metric ${left.metric.toFixed(3)} \u2192 ${right.metric.toFixed(3)}`);
  }
  return { same: lines.length === 0, lines };
}

/**
 * The run folder a capture names in the hash, so a shelf can be rendered against a real attempt
 * rather than a fixture. The station uses it only when it is present; otherwise the shelf reads
 * the attempt in view.
 */
export function shelfRootFromHash(hash: string): string | null {
  const named = new URLSearchParams(hash.replace(/^#/, '')).get('shelf');
  return named === null || named === '' ? null : named;
}
