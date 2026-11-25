/**
 * The rig: the machine an attempt actually ran on, written beside the attempt.
 *
 * A rig is not a preference, it is provenance. Two attempts that differ in a config and also in
 * the machine are two changes at once, and a diff that names only the config claims more than it
 * knows. So a rig is recorded as its own file beside the attempt rather than as a column in
 * somebody else's table: nothing that already writes the record has to change, and a rig can be
 * read, copied or missing on its own.
 *
 * **A field the machine cannot answer is null and says why.** This build runs the simulation on
 * the CPU in an environment with no torch in it, so `gpu` and `torch` are null here with a
 * sentence rather than a version nobody installed. A rig with an invented field is worse than no
 * rig, because the invented one gets compared.
 */

export interface RigRecord {
  readonly version: 1;
  readonly attemptId: string;
  readonly hostname: string;
  /** `darwin 25.0.0`, `linux 6.8.0`: the operator system and its release in one word pair. */
  readonly platform: string;
  readonly arch: string;
  /** The CPU model the kernel reports, in its own words. */
  readonly cpu: string;
  readonly cores: number;
  readonly memoryGb: number;
  /** The interpreter's version, `3.11.9`, or null when nothing answered for it. */
  readonly python: string | null;
  readonly pythonPath: string | null;
  /** Null here and true: this build's simulation environment holds no torch at all. */
  readonly torch: string | null;
  /** Null here: no GPU is queried, because the simulation runs on the CPU. */
  readonly gpu: string | null;
  readonly recordedAt: string;
}

/**
 * `this machine · darwin x64 · 8 cores · 16 GB · python 3.11.9`, or the parts that answered.
 *
 * The hostname comes first because it is what tells two rigs apart when everything else matches.
 */
export function rigLine(rig: RigRecord): string {
  const parts = [rig.hostname, `${rig.platform} ${rig.arch}`, `${rig.cores} cores`, `${rig.memoryGb} GB`];
  if (rig.python !== null) parts.push(`python ${rig.python}`);
  if (rig.torch !== null) parts.push(`torch ${rig.torch}`);
  if (rig.gpu !== null) parts.push(rig.gpu);
  return parts.join(' \u00b7 ');
}

/**
 * What this rig cannot say, in the sentences a person reads.
 *
 * Printed beside the row rather than collected into a footnote: the absence of a GPU is a fact
 * about what the number means, not a caveat about the record.
 */
export function rigAbsences(rig: RigRecord): readonly string[] {
  const absences: string[] = [];
  if (rig.torch === null) {
    absences.push('torch: this environment holds none, so this run was not a torch fit');
  }
  if (rig.gpu === null) {
    absences.push('gpu: none was queried, because the simulation runs on the CPU');
  }
  if (rig.python === null) {
    absences.push('python: nothing answered for the interpreter this run used');
  }
  return absences;
}

/** How two rigs differ, or the sentence saying which side cannot answer. */
export function diffRigs(
  left: RigRecord | null,
  right: RigRecord | null,
  names = { left: 'the first attempt', right: 'the second attempt' },
): { readonly differences: readonly string[]; readonly absence: string | null } {
  if (left === null && right === null) {
    return { differences: [], absence: 'rig: neither attempt names one, so there is nothing to compare' };
  }
  if (left === null || right === null) {
    return {
      differences: [],
      // The side that has a rig is the one worth naming: the other side's absence is the point.
      absence: `rig: only ${left === null ? names.right : names.left} names one, so the difference is an absence rather than a change`,
    };
  }
  const fields: ReadonlyArray<[string, keyof RigRecord]> = [
    ['hostname', 'hostname'],
    ['platform', 'platform'],
    ['cpu', 'cpu'],
    ['cores', 'cores'],
    ['memoryGb', 'memoryGb'],
    ['python', 'python'],
    ['torch', 'torch'],
    ['gpu', 'gpu'],
  ];
  const differences = fields
    .filter(([, key]) => left[key] !== right[key])
    .map(([label, key]) => `rig.${label}  ${String(left[key])} \u2192 ${String(right[key])}`);
  return { differences, absence: null };
}
