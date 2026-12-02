/**
 * The model-loss report: how much of a divergence between two files is the *files*, not the physics.
 *
 * K8's honest comparison runs one engine under two solver regimes, so the engine is a constant. The
 * other direction matters just as much: a person who points this at a URDF and an MJCF of "the same
 * robot" and sees the trajectories part company could easily conclude the engines disagree, when what
 * disagrees is the two descriptions. This module measures that instead — per-link mass, inertia and
 * geometry count, read from the compiled model on both sides — so a difference is attributed before
 * it is reported.
 *
 * Nothing here steps anything. It is two `model` calls and arithmetic over what they return.
 */
import { MujocoWorker } from './mujoco.ts';
import type { MujocoModelReport } from '../../shared/mujoco.ts';

export interface ModelLossLink {
  /** The normalised key both files agree on: `panda_link1` and `link1` are `link1`. */
  readonly key: string;
  readonly urdfName: string;
  readonly mjcfName: string;
  readonly urdfMass: number;
  readonly mjcfMass: number;
  readonly massDeltaPct: number;
  readonly inertiaDeltaPct: number;
  readonly urdfGeoms: number;
  readonly mjcfGeoms: number;
}

export interface ModelLossFinding {
  readonly link: string;
  readonly field: 'mass' | 'inertia' | 'geoms';
  readonly urdf: number;
  readonly mjcf: number;
  readonly deltaPct: number;
  readonly sentence: string;
}

export interface ModelLossReport {
  /** Never `engine-difference`: this report exists to say the other thing. */
  readonly kind: 'model-loss';
  readonly urdfPath: string;
  readonly mjcfPath: string;
  readonly totalMass: { readonly urdf: number; readonly mjcf: number; readonly deltaPct: number };
  readonly geoms: { readonly urdf: number; readonly mjcf: number };
  readonly joints: { readonly urdf: number; readonly mjcf: number };
  readonly links: readonly ModelLossLink[];
  readonly unmatched: { readonly urdfOnly: readonly string[]; readonly mjcfOnly: readonly string[] };
  readonly findings: readonly ModelLossFinding[];
  /** The single largest named difference, or null when the two files agree inside the threshold. */
  readonly largest: ModelLossFinding | null;
  readonly sentence: string;
}

export interface ModelLossOptions {
  readonly python: string;
  readonly script: string;
  readonly urdfPath: string;
  readonly mjcfPath: string;
  /** Percentage below which a difference is not named. Five percent is the default. */
  readonly thresholdPct?: number;
}

/** The key two descriptions of one link share: case, a `panda_` prefix and underscores removed. */
export function linkKey(name: string): string {
  return name.toLowerCase().replace(/^panda_/, '').replace(/_/g, '');
}

function pct(value: number, reference: number): number {
  if (reference === 0) return value === 0 ? 0 : Number.POSITIVE_INFINITY;
  return ((value - reference) / reference) * 100;
}

function inertiaDelta(urdf: readonly number[], mjcf: readonly number[]): number {
  let worst = 0;
  for (let index = 0; index < Math.min(urdf.length, mjcf.length); index += 1) {
    const reference = mjcf[index] ?? 0;
    const mine = urdf[index] ?? 0;
    if (reference === 0 && mine === 0) continue;
    const difference = Math.abs(pct(mine, reference));
    worst = Math.max(worst, Number.isFinite(difference) ? difference : 9999);
  }
  return worst;
}

async function compile(options: ModelLossOptions, file: string): Promise<MujocoModelReport> {
  const worker = new MujocoWorker({ python: options.python, script: options.script });
  try {
    await worker.load(file, 60_000);
    return await worker.model();
  } finally {
    await worker.close();
  }
}

export async function reportModelLoss(options: ModelLossOptions): Promise<ModelLossReport> {
  const threshold = options.thresholdPct ?? 5;
  const [urdf, mjcf] = [await compile(options, options.urdfPath), await compile(options, options.mjcfPath)];

  const urdfLinks = new Map(urdf.bodies.filter((body) => body.name !== 'world').map((body) => [linkKey(body.name), body]));
  const mjcfLinks = new Map(mjcf.bodies.filter((body) => body.name !== 'world').map((body) => [linkKey(body.name), body]));
  const links: ModelLossLink[] = [];
  const findings: ModelLossFinding[] = [];
  for (const [key, mine] of [...urdfLinks].sort(([a], [b]) => a.localeCompare(b))) {
    const theirs = mjcfLinks.get(key);
    if (theirs === undefined) continue;
    const massDeltaPct = pct(mine.mass, theirs.mass);
    const inertia = inertiaDelta(mine.inertia, theirs.inertia);
    links.push({
      key,
      urdfName: mine.name,
      mjcfName: theirs.name,
      urdfMass: mine.mass,
      mjcfMass: theirs.mass,
      massDeltaPct,
      inertiaDeltaPct: inertia,
      urdfGeoms: mine.geoms,
      mjcfGeoms: theirs.geoms,
    });
    if (Number.isFinite(massDeltaPct) && Math.abs(massDeltaPct) > threshold) {
      findings.push({
        link: key,
        field: 'mass',
        urdf: mine.mass,
        mjcf: theirs.mass,
        deltaPct: massDeltaPct,
        sentence: `${key}: the URDF declares ${mine.mass.toFixed(4)} kg and the MJCF ${theirs.mass.toFixed(4)} kg, ${massDeltaPct.toFixed(1)}% apart`,
      });
    }
    if (inertia > threshold) {
      findings.push({
        link: key,
        field: 'inertia',
        urdf: Math.max(...mine.inertia),
        mjcf: Math.max(...theirs.inertia),
        deltaPct: inertia,
        sentence: `${key}: the principal inertia differs by ${inertia.toFixed(1)}%, largest axis ${Math.max(...mine.inertia).toFixed(6)} against ${Math.max(...theirs.inertia).toFixed(6)} kg m²`,
      });
    }
    if (mine.geoms !== theirs.geoms) {
      findings.push({
        link: key,
        field: 'geoms',
        urdf: mine.geoms,
        mjcf: theirs.geoms,
        deltaPct: pct(mine.geoms, theirs.geoms),
        sentence: `${key}: the URDF compiles to ${mine.geoms} geom(s) and the MJCF to ${theirs.geoms}, so the contact geometry is not the same surface`,
      });
    }
  }

  const largest = findings.reduce<ModelLossFinding | null>((best, finding) => {
    if (best === null) return finding;
    return Math.abs(finding.deltaPct) > Math.abs(best.deltaPct) ? finding : best;
  }, null);

  const totalMass = { urdf: urdf.totalMass, mjcf: mjcf.totalMass, deltaPct: pct(urdf.totalMass, mjcf.totalMass) };
  const unmatched = {
    urdfOnly: [...urdfLinks.keys()].filter((key) => !mjcfLinks.has(key)).sort(),
    mjcfOnly: [...mjcfLinks.keys()].filter((key) => !urdfLinks.has(key)).sort(),
  };
  const sentence = findings.length === 0
    ? `model difference, not an engine difference: the URDF and the MJCF agree within ${threshold}% on every matched link (${links.length} links, ${totalMass.urdf.toFixed(3)} kg against ${totalMass.mjcf.toFixed(3)} kg)`
    : `model difference, not an engine difference: the URDF and the MJCF disagree on ${new Set(findings.map((finding) => finding.link)).size} of ${links.length} matched links, ${findings.length} named differences, largest ${largest?.field} on ${largest?.link} at ${Math.abs(largest?.deltaPct ?? 0).toFixed(1)}%`;

  return {
    kind: 'model-loss',
    urdfPath: options.urdfPath,
    mjcfPath: options.mjcfPath,
    totalMass,
    geoms: { urdf: urdf.ngeom, mjcf: mjcf.ngeom },
    joints: { urdf: urdf.njnt, mjcf: mjcf.njnt },
    links,
    unmatched,
    findings,
    largest,
    sentence,
  };
}
