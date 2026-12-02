/**
 * The workspace report, v0.1.
 *
 * Discovery reads a user's project and writes this report. Every value is a field with its own
 * status, the files and lines it came from, and a sentence saying why. The report as a whole carries
 * a summary per entity, and a bounds block that says what the scan read, skipped or cancelled. A
 * field that could not be read is `unknown` or `error`; it is never a plausible default.
 *
 * B1 defines the shape only. B2/B3 fill it with static discovery; B4 adds the opt-in executable
 * load; B5 caches it. The JSON Schema in `docs/schemas/workspace.v0.1.json` mirrors this file.
 */

/** The schema string a report carries and the JSON Schema declares. */
export const WORKSPACE_SCHEMA = 'kepler.workspace.v0.1' as const;

/** How a field was decided. */
export type WorkspaceStatus = 'found' | 'inferred' | 'unknown' | 'error';

/** A file and a one-based line the fact was read from. */
export interface WorkspaceEvidence {
  /** The project-relative file. */
  readonly file: string;
  /** The one-based line. */
  readonly line: number;
}

/** One discovered value, with the three facts every value must carry. */
export interface WorkspaceField<T> {
  /** The value, or null when it is unknown or errored. */
  readonly value: T | null;
  /** How the value was decided. */
  readonly status: WorkspaceStatus;
  /** Every file and line the value rests on; empty when there is none. */
  readonly evidence: readonly WorkspaceEvidence[];
  /** Why the value is what it is, in a sentence. */
  readonly reason: string;
}

/** The summary every discovered entity carries beside its fields. */
export interface WorkspaceEntity {
  /** A stable id within the report. */
  readonly id: string;
  /** How the entity as a whole was decided. */
  readonly status: WorkspaceStatus;
  /** Every file and line the entity rests on. */
  readonly evidence: readonly WorkspaceEvidence[];
  /** Why the entity is in the report, in a sentence. */
  readonly reason: string;
}

/** A robot, as discovery can describe one. */
export interface WorkspaceRobot extends WorkspaceEntity {
  /** The name the source gives the robot. */
  readonly name: WorkspaceField<string>;
  /** The file the kinematic model was read from. */
  readonly source: WorkspaceField<string>;
  /** How many links the model declares. */
  readonly links: WorkspaceField<number>;
  /** How many joints the model declares. */
  readonly joints: WorkspaceField<number>;
}

/** A sensor the project declares. */
export interface WorkspaceSensor extends WorkspaceEntity {
  /** The sensor's kind. */
  readonly kind: WorkspaceField<string>;
  /** The frame the sensor is attached to. */
  readonly frame: WorkspaceField<string>;
  /** The declared sample rate in hertz. */
  readonly hz: WorkspaceField<number>;
}

/** A dataset the project holds or names. */
export interface WorkspaceDataset extends WorkspaceEntity {
  /** The format, in the intake ladder's own words. */
  readonly format: WorkspaceField<string>;
  /** The number of episodes, when the index states it. */
  readonly episodes: WorkspaceField<number>;
  /** The frames per second, when the index states it. */
  readonly fps: WorkspaceField<number>;
}

/** A world or scene file. */
export interface WorkspaceWorld extends WorkspaceEntity {
  /** The format, such as mjcf, urdf, sdf, usd or xacro. */
  readonly format: WorkspaceField<string>;
  /** The project-relative path. */
  readonly path: WorkspaceField<string>;
}

/** A simulator the project names or implies. */
export interface WorkspaceSimulator extends WorkspaceEntity {
  /** The engine's name. */
  readonly engine: WorkspaceField<string>;
  /** The version the project pins, when it does. */
  readonly version: WorkspaceField<string>;
}

/** A policy or checkpoint the project holds. */
export interface WorkspacePolicy extends WorkspaceEntity {
  /** The policy family, as the checkpoint or config names it. */
  readonly family: WorkspaceField<string>;
  /** The checkpoint path or digest, when one is named. */
  readonly checkpoint: WorkspaceField<string>;
}

/** A command the project can run. */
export interface WorkspaceCommand extends WorkspaceEntity {
  /** The argv, verbatim. */
  readonly argv: WorkspaceField<readonly string[]>;
  /** The folder the command runs in. */
  readonly cwd: WorkspaceField<string>;
}

/** A machine a job can run on. */
export interface WorkspaceCompute extends WorkspaceEntity {
  /** The transport: local, ssh, slurm, kaggle or other. */
  readonly kind: WorkspaceField<string>;
  /** The hardware, in the target's own words. */
  readonly hardware: WorkspaceField<string>;
  /** The cost per hour in US dollars, when it is known. */
  readonly costPerHourUsd: WorkspaceField<number>;
}

/** What an unknown is waiting on. */
export type WorkspaceNeeds = 'executable-load' | 'user' | 'adapter' | 'unknown';

/** A fact discovery could not decide, kept by name. */
export interface WorkspaceUnknown extends WorkspaceEntity {
  /** The path or object the unknown belongs to. */
  readonly path: string;
  /** What would answer it. */
  readonly needed: WorkspaceNeeds;
}

/** The severity of a diagnostic. */
export type WorkspaceSeverity = 'error' | 'warning' | 'info';

/** A diagnostic discovery produced, with the file and line it points at. */
export interface WorkspaceDiagnostic extends WorkspaceEntity {
  /** The physical object the check names, when one exists. */
  readonly subject?: string;
  /** The exact overlay action inferred from this finding, absent when it is not safe to automate. */
  readonly physicalFix?:
    | { readonly kind: 'joint-angle-unit'; readonly joint: string; readonly unit: 'deg' }
    | { readonly kind: 'mesh-scale'; readonly link: string; readonly mesh: string; readonly scale: readonly [number, number, number] };
  /** A stable code, such as a physical-invariant code. */
  readonly code: string;
  /** How serious it is. */
  readonly severity: WorkspaceSeverity;
  /** The sentence a person reads. */
  readonly message: string;
  /** The source's static mesh reference, when a scale finding can be safely tied to one link. */
  readonly meshReference?: { readonly link: string; readonly mesh: string };
}

/** What the scan read, skipped, and whether it was cancelled. */
export interface WorkspaceBounds {
  /** Files read to completion. */
  readonly filesScanned: number;
  /** Files skipped for a bound. */
  readonly filesSkipped: number;
  /** Bytes read. */
  readonly bytesRead: number;
  /** Wall-clock seconds the scan spent. */
  readonly seconds: number;
  /** Every skip, in the scanner's own words. */
  readonly skipped: readonly string[];
  /** Whether a person or a bound stopped the scan early. */
  readonly cancelled: boolean;
}

/** One workspace report. */
export interface WorkspaceReport {
  /** The schema this report is written against. */
  readonly schema: typeof WORKSPACE_SCHEMA;
  /** The project root the report is about. */
  readonly root: string;
  /** When the scan ran, ISO form. */
  readonly generatedAt: string;
  /** Every robot found or inferred. */
  readonly robots: readonly WorkspaceRobot[];
  /** Every sensor found or inferred. */
  readonly sensors: readonly WorkspaceSensor[];
  /** Every dataset found or inferred. */
  readonly datasets: readonly WorkspaceDataset[];
  /** Every world or scene file found. */
  readonly worlds: readonly WorkspaceWorld[];
  /** Every simulator found or inferred. */
  readonly simulators: readonly WorkspaceSimulator[];
  /** Every policy or checkpoint found. */
  readonly policies: readonly WorkspacePolicy[];
  /** Every command found or composed. */
  readonly commands: readonly WorkspaceCommand[];
  /** Every machine the project can use. */
  readonly compute: readonly WorkspaceCompute[];
  /** Every fact discovery could not decide. */
  readonly unknowns: readonly WorkspaceUnknown[];
  /** Every diagnostic produced by the scan. */
  readonly diagnostics: readonly WorkspaceDiagnostic[];
  /** What the scan read, skipped and cancelled. */
  readonly bounds: WorkspaceBounds;
}
