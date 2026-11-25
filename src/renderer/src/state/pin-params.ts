import { rowsOf, type DatasetState } from './episodes';

/**
 * The episodes a pin action is about, as the table is showing them.
 *
 * A reference set is what a person chose to measure over, so the window hands main the rows on
 * screen in the order on screen — never an invented range and never "everything" when the table is
 * showing a filtered view. An empty table pins nothing, and the action refuses with a sentence
 * saying so rather than pinning a set nobody chose.
 */
export function pinParams(dataset: DatasetState): readonly number[] {
  return rowsOf(dataset).map((row) => row.index);
}
