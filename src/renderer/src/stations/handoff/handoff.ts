/**
 * The handoff: the one artefact that leaves the application for another person.
 *
 * Everything on it is a number that already exists somewhere in the product, with
 * the design it was measured under beside it, and one text box. The box is the
 * only free prose in the whole surface, which is the argument the product makes:
 * a claim that crosses to another person arrives carrying its evidence, and the
 * one place a human writes words is the one place a human is accountable.
 */
import type { AuditReport } from '../../../../shared/audit';
import type { FossilEvaluation } from '../../../../shared/fossil';

export interface HandoffInterval {
  readonly label: string;
  readonly rate: number;
  readonly low: number;
  readonly high: number;
  readonly n: number;
  readonly seeds: string | null;
}

export interface HandoffEpisode {
  readonly episode: number;
  readonly frame: number | null;
  readonly check: string;
  /** Frames are for landing on; a timestamp would make a reader scrub toward it. */
  readonly where: string;
}

export interface HandoffInput {
  readonly referenceRoot: string;
  readonly intervals: readonly HandoffInterval[];
  readonly episodes: readonly HandoffEpisode[];
  readonly note: string;
}

/**
 * The three worst episodes, by how many checks fired on each and then by how
 * early the defect is visible, because a reader who opens one wants the one with
 * the most wrong with it.
 */
export function worstEpisodes(report: AuditReport, limit = 3): HandoffEpisode[] {
  const byEpisode = new Map<number, { frame: number | null; checks: string[] }>();
  for (const flag of report.flags) {
    if (flag.episode === null) continue;
    const entry = byEpisode.get(flag.episode);
    if (entry === undefined) {
      byEpisode.set(flag.episode, { frame: flag.frame, checks: [flag.kind] });
    } else {
      entry.checks.push(flag.kind);
      if (flag.frame !== null && (entry.frame === null || flag.frame < entry.frame)) {
        entry.frame = flag.frame;
      }
    }
  }
  return [...byEpisode.entries()]
    .sort((a, b) => b[1].checks.length - a[1].checks.length || a[0] - b[0])
    .slice(0, limit)
    .map(([episode, entry]) => ({
      episode,
      frame: entry.frame,
      check: [...new Set(entry.checks)].join(', '),
      where: entry.frame === null ? `episode ${episode}` : `episode ${episode} \u00b7 frame ${entry.frame}`,
    }));
}

/** `65.4% [61.1, 69.4] n=500 seeds 1000-1499` */
export function intervalLine(interval: HandoffInterval): string {
  const seeds = interval.seeds === null ? 'no seeds named' : `seeds ${interval.seeds}`;
  return `${interval.rate.toFixed(1)}% [${interval.low.toFixed(1)}, ${interval.high.toFixed(1)}] n=${interval.n} ${seeds}`;
}

/**
 * The card as Markdown, which is what `Cmd C` puts on the clipboard and what ends
 * up pasted into somebody's Slack. Composed from the same fields the card renders,
 * so what is pasted cannot disagree with what was read.
 */
export function handoffMarkdown(input: HandoffInput): string {
  const lines: string[] = [];
  lines.push('# Kepler handoff');
  lines.push('');
  lines.push(`Reference set: \`${input.referenceRoot}\``);
  lines.push('');
  lines.push('## What was measured');
  for (const interval of input.intervals) {
    lines.push(`- ${interval.label}: ${intervalLine(interval)}`);
  }
  lines.push('');
  lines.push('## Worst episodes');
  for (const episode of input.episodes) {
    lines.push(`- ${episode.where} \u00b7 ${episode.check}`);
  }
  if (input.note.trim().length > 0) {
    lines.push('');
    lines.push('## Note');
    lines.push(input.note.trim());
  }
  lines.push('');
  lines.push('_Intervals are Wilson 95 percent. A difference inside them is not a result._');
  return lines.join('\n');
}

/** The intervals a card carries, given the two evaluations it compares. */
export function intervalsOf(
  candidate: FossilEvaluation,
  baseline: FossilEvaluation,
  lows: { candidate: number; baseline: number },
  highs: { candidate: number; baseline: number },
): HandoffInterval[] {
  const range = (evaluation: FossilEvaluation): string | null =>
    evaluation.seedMin === null || evaluation.seedMax === null
      ? null
      : `${evaluation.seedMin}-${evaluation.seedMax}`;
  return [
    {
      label: `the first ${candidate.rollouts}`,
      rate: candidate.rate,
      low: lows.candidate,
      high: highs.candidate,
      n: candidate.rollouts,
      seeds: range(candidate),
    },
    {
      label: `all ${baseline.rollouts}`,
      rate: baseline.rate,
      low: lows.baseline,
      high: highs.baseline,
      n: baseline.rollouts,
      seeds: range(baseline),
    },
  ];
}
