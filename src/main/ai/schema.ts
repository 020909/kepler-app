/**
 * The keys a config may have, read from the code rather than from a schema file.
 *
 * diffusion_policy reads its config through OmegaConf, so there is no dataclass to
 * introspect: the code says `cfg.policy.device` and that reference *is* the schema. So
 * the allowed keys are the `cfg.` paths the target class actually reads. A proposed
 * key that appears nowhere in the code is a key nothing will ever read.
 */
const CFG_REFERENCE = /\bcfg\.([A-Za-z_][\w]*(?:\.[A-Za-z_][\w]*)*)/g;
const CONSTRUCTOR = /def __init__\(([\s\S]*?)\)\s*(?:->[^:]+)?:/g;
const DATACLASS_FIELD = /^\s{4}([a-z_][\w]*)\s*:\s*[\w\[\]., |]+/gm;

/**
 * Every key the target will actually read, from the three places they come from in
 * this codebase: `cfg.` paths for a Hydra workspace, constructor parameters for a
 * policy built by `hydra.utils.instantiate`, and dataclass fields.
 */
export function keysReadFrom(source: string): Set<string> {
  const keys = new Set<string>();
  for (const match of source.matchAll(CFG_REFERENCE)) {
    const parts = match[1]!.split('.');
    for (let index = 1; index <= parts.length; index += 1) {
      keys.add(parts.slice(0, index).join('.'));
    }
  }

  for (const match of source.matchAll(CONSTRUCTOR)) {
    const signature = match[1]!;
    for (const raw of signature.split(',')) {
      const name = raw.split(/[:=]/)[0]?.trim() ?? '';
      if (name === '' || name === 'self' || name === 'cls' || name.startsWith('**')) continue;
      if (/^[a-z_][\w]*$/.test(name)) keys.add(name);
    }
  }

  for (const match of source.matchAll(DATACLASS_FIELD)) {
    keys.add(match[1]!);
  }
  return keys;
}

export interface KeyCheck {
  readonly key: string;
  readonly known: boolean;
  /** The closest key the code does read, when the proposed one is not among them. */
  readonly suggestion: string | null;
}

function distance(a: string, b: string): number {
  const rows = a.length + 1;
  const columns = b.length + 1;
  const grid: number[][] = Array.from({ length: rows }, () => new Array<number>(columns).fill(0));
  for (let row = 0; row < rows; row += 1) grid[row]![0] = row;
  for (let column = 0; column < columns; column += 1) grid[0]![column] = column;
  for (let row = 1; row < rows; row += 1) {
    for (let column = 1; column < columns; column += 1) {
      const cost = a[row - 1] === b[column - 1] ? 0 : 1;
      grid[row]![column] = Math.min(
        grid[row - 1]![column]! + 1,
        grid[row]![column - 1]! + 1,
        grid[row - 1]![column - 1]! + cost,
      );
    }
  }
  return grid[rows - 1]![columns - 1]!;
}

/**
 * Whether a proposed key is one the code reads. The suggestion is there because the
 * commonest diagnostic in the world is a one character typo and the answer should be
 * free.
 */
export function checkKey(key: string, keys: ReadonlySet<string>): KeyCheck {
  if (keys.has(key)) return { key, known: true, suggestion: null };
  const leaf = key.split('.').at(-1) ?? key;
  let best: string | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const candidate of keys) {
    const candidateLeaf = candidate.split('.').at(-1) ?? candidate;
    const score = distance(leaf, candidateLeaf);
    if (score < bestDistance) {
      bestDistance = score;
      best = candidate;
    }
  }
  return { key, known: false, suggestion: bestDistance <= 3 ? best : null };
}
