/**
 * The Data station's histograms, read from the data rather than left empty.
 *
 * The source carries a dataset's identity, episodes and findings, but not a distribution; the values
 * live in the parquet rows, which the main process already reads for Visualise through
 * `kepler:data:episode`. Reading them here is why the section draws at all: it used to be handed an
 * empty list by `dataSourceOf` and never drew on any dataset.
 *
 * So the station reads the first episode through that channel and labels what it gets: the
 * recorded joints, by position, because a dataset that declares no joint names has no better name
 * to give them. Nothing here invents a unit or a number — a dimension with no values is dropped
 * rather than drawn as a flat line.
 */
import { useEffect, useState } from 'react';
import type { DataSource } from './data';

export interface DataStat {
  readonly feature: string;
  readonly unit: string;
  readonly values: readonly number[];
}

/** One histogram per recorded joint, from one episode's own rows. */
export function statsFromStreams(signal: { readonly states: readonly (readonly number[])[] }): readonly DataStat[] {
  const dimensions = signal.states[0]?.length ?? 0;
  if (dimensions === 0) return [];
  return Array.from({ length: dimensions }, (_, joint) => ({
    feature: `joint ${joint + 1}`,
    /** The observation's own unit is not declared in the dataset; a made-up one would be a lie. */
    unit: '',
    values: signal.states
      .map((row) => row[joint])
      .filter((value): value is number => typeof value === 'number' && Number.isFinite(value)),
  }));
}

/**
 * The first episode is read once, and once per dataset.
 *
 * The read is keyed on the root and the first episode, so opening another dataset reads that one
 * instead of keeping the last; a folder that cannot answer leaves the section empty rather than
 * drawing a guess.
 */
export function useDatasetStats(source: DataSource): readonly DataStat[] {
  const root = source.status === 'ready' ? source.root : null;
  const episode = source.status === 'ready' ? (source.episodes[0]?.index ?? null) : null;
  const [read, setRead] = useState<readonly DataStat[] | null>(null);

  useEffect(() => {
    setRead(null);
    if (root === null || episode === null) return undefined;
    const bridge = typeof window === 'undefined' ? undefined : window.kepler;
    if (typeof bridge?.dataEpisode !== 'function') return undefined;
    let live = true;
    void bridge
      .dataEpisode({ root, episode })
      .then((signal) => {
        if (live) setRead(signal === null ? [] : statsFromStreams(signal));
      })
      .catch(() => {
        if (live) setRead([]);
      });
    return () => {
      live = false;
    };
  }, [root, episode]);

  if (source.status !== 'ready') return [];
  return read ?? [];
}
