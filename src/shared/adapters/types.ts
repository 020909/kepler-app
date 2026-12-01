import type { AttemptRecord, LaunchPlan } from '../attempt.ts';
import type { Capability, Embodiment, SensorSpec } from '../embodiment/types.ts';
import type { IntakeReport, IntakeRequest } from '../intake.ts';
import type { DatasetIndex, DatasetVerifyResult } from '../lerobot.ts';
import type { PairedResult } from '../paired.ts';
import type { PhysicsAudit } from '../physics-audit.ts';
import type { ScenePlan, Triple } from '../scene.ts';
import type { Estimate } from '../stats.ts';

/**
 * The nine typed adapter contracts.
 *
 * A10 fixes the boundary between the desktop and the things it drives: a robot, a sensor, a
 * dataset, a simulator, a policy, a trainer, an evaluator, a compute target and a deployment
 * target. Every adapter has the same three calls — probe, capabilities and health — and its own
 * closed set of error codes. The domain methods reuse the types the product already has rather than
 * restating a second dataset, a second estimate or a second physics audit.
 *
 * An adapter that cannot answer says why in its own code; it never returns an empty success. The
 * result type makes a caller handle the refusal before it can read a value.
 */

/** The nine adapter families. */
export type AdapterKind =
  | 'robot'
  | 'sensor'
  | 'dataset'
  | 'simulator'
  | 'policy'
  | 'trainer'
  | 'evaluator'
  | 'compute'
  | 'deployment';

/** A refusal from one adapter, named by a code the caller can branch on. */
export interface AdapterFailure<Code extends string = string> {
  /** The adapter's own closed-list code. */
  readonly code: Code;
  /** The sentence a person reads, in the adapter's own words. */
  readonly message: string;
}

/** A value or a refusal, never both and never neither. */
export type AdapterResult<T, Code extends string = string> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: AdapterFailure<Code> };

/** What a probe found, and how strongly it supports the answer. */
export interface ProbeResult {
  /** Whether this adapter recognises the folder it was given. */
  readonly found: boolean;
  /** Confidence from 0 to 1, from the evidence the adapter actually read. */
  readonly confidence: number;
  /** One sentence a person reads. */
  readonly sentence: string;
  /** The files or facts the answer rests on. */
  readonly evidence: readonly string[];
}

/** The three states an adapter health check can be in. */
export type HealthState = 'ok' | 'degraded' | 'unavailable';

/** The answer to `health`, with the moment it was taken. */
export interface HealthStatus {
  /** Whether the adapter can answer now, can answer with a caveat, or cannot answer. */
  readonly state: HealthState;
  /** The sentence a surface prints beside the state. */
  readonly sentence: string;
  /** When the check ran, ISO form. */
  readonly checkedAt: string;
}

/** One operation and what this adapter says about it. */
export interface AdapterCapability {
  /** The operation, in the adapter's own vocabulary. */
  readonly operation: string;
  /** Supported, unsupported with a reason, or waiting on a named requirement. */
  readonly capability: Capability;
}

/** Every operation this adapter has an answer for. */
export interface CapabilityManifest {
  /** The answers, in the order the adapter wants them read. */
  readonly operations: readonly AdapterCapability[];
}

/** The three calls every adapter shares. */
export interface Adapter<Code extends string = string> {
  /** Which family this adapter belongs to. */
  readonly kind: AdapterKind;
  /** A stable id, unique within the project. */
  readonly id: string;
  /** The name a person reads. */
  readonly name: string;
  /** Read a folder and say whether this adapter recognises what is there. */
  probe(root: string): Promise<AdapterResult<ProbeResult, Code>>;
  /** What this adapter can and cannot do, with the reason on each answer. */
  capabilities(): CapabilityManifest;
  /** Whether it can answer now. */
  health(): Promise<AdapterResult<HealthStatus, Code>>;
}

// Robot ---------------------------------------------------------------------------------------

/** The closed list of errors a robot adapter can return. */
export type RobotErrorCode =
  | 'PARSE_SYNTAX_ERROR'
  | 'MISSING_MESH_ASSET'
  | 'NON_PHYSICAL_INERTIA'
  | 'XACRO_ARG_REQUIRED'
  | 'KINEMATIC_LOOP_UNSUPPORTED';

/** A robot adapter carries the embodiment it parsed or built. */
export interface RobotAdapter extends Adapter<RobotErrorCode> {
  /** This adapter is a robot. */
  readonly kind: 'robot';
  /** The machine, in the shared embodiment contract. */
  readonly embodiment: Embodiment;
}

// Sensor --------------------------------------------------------------------------------------

/** The closed list of errors a sensor adapter can return. */
export type SensorErrorCode =
  | 'UNCALIBRATED_SENSOR'
  | 'FRAME_NOT_IN_TF_TREE'
  | 'FRAME_CONVENTION_AMBIGUOUS';

/** One read from a sensor, with the clock and unit the source used. */
export interface SensorFrame {
  /** The source timestamp, ISO form, or null when the source did not stamp it. */
  readonly at: string | null;
  /** The values this read carries, by channel name. */
  readonly values: Readonly<Record<string, number | string>>;
}

/** A sensor adapter describes one sensor and reads it on demand. */
export interface SensorAdapter extends Adapter<SensorErrorCode> {
  /** This adapter is a sensor. */
  readonly kind: 'sensor';
  /** The sensor's declaration. */
  readonly sensor: SensorSpec;
  /** Read the sensor once. */
  read(): Promise<AdapterResult<SensorFrame, SensorErrorCode>>;
}

// Dataset -------------------------------------------------------------------------------------

/** The closed list of errors a dataset adapter can return. */
export type DatasetErrorCode =
  | 'TIMESTAMP_MONOTONICITY_VIOLATION'
  | 'CAMERA_STATE_SKEW_EXCEEDED'
  | 'CODEC_UNSUPPORTED'
  | 'MISSING_NORMALIZATION_STATS';

/** A dataset adapter opens, verifies and converts the formats the build already reads. */
export interface DatasetAdapter extends Adapter<DatasetErrorCode> {
  /** This adapter is a dataset. */
  readonly kind: 'dataset';
  /** Open a dataset folder and return the index the product already uses. */
  open(root: string): Promise<AdapterResult<DatasetIndex, DatasetErrorCode>>;
  /** Run the structural verification over a folder. */
  verify(root: string): Promise<AdapterResult<DatasetVerifyResult, DatasetErrorCode>>;
  /** Convert a foreign folder through the existing intake ladder. */
  intake(request: IntakeRequest): Promise<AdapterResult<IntakeReport, DatasetErrorCode>>;
}

// Simulator -----------------------------------------------------------------------------------

/** The closed list of errors a simulator adapter can return. */
export type SimulatorErrorCode =
  | 'SIM_BINARY_MISSING'
  | 'GPU_REQUIRED_UNAVAILABLE'
  | 'PHYSICS_NAN_DIVERGENCE'
  | 'CONVERSION_LOSS_BLOCKER';

/** The state a simulator reports after a reset or a step. */
export interface SimulatorState {
  /** The simulator's own time in seconds. */
  readonly time: number;
  /** The arm's joint positions, in the embodiment's order. */
  readonly qpos: readonly number[];
  /** Where the tool tip ended up, in the world. */
  readonly tool: Triple;
}

/** One loaded simulator, stepped by the caller. */
export interface SimulatorSession {
  /** Reset to a named joint vector and object pose. */
  reset(input: { readonly joints: readonly number[]; readonly object: Triple }): Promise<AdapterResult<SimulatorState, SimulatorErrorCode>>;
  /** Step the physics for a number of control frames. */
  step(control: readonly number[], frames?: number): Promise<AdapterResult<SimulatorState, SimulatorErrorCode>>;
  /** Close the simulator and release its process or model. */
  close(): Promise<void>;
}

/** A simulator adapter loads a scene and reports its physics audit. */
export interface SimulatorAdapter extends Adapter<SimulatorErrorCode> {
  /** This adapter is a simulator. */
  readonly kind: 'simulator';
  /** Load a plan, or refuse with the code that says why. */
  load(plan: ScenePlan): Promise<AdapterResult<SimulatorSession, SimulatorErrorCode>>;
  /** Read the step log a run wrote and produce the existing physics audit. */
  audit(folder: string): Promise<AdapterResult<PhysicsAudit, SimulatorErrorCode>>;
}

// Policy --------------------------------------------------------------------------------------

/** The closed list of errors a policy adapter can return. */
export type PolicyErrorCode =
  | 'IO_SHAPE_MISMATCH'
  | 'UNIT_MISMATCH'
  | 'LATENCY_BUDGET_EXCEEDED'
  | 'WEIGHTS_LICENSE_UNACCEPTED';

/**
 * What a policy is, in the three dimensions that must not be guessed.
 *
 * A chunked VLA, a reasoning policy and a scripted controller do not share a shape, but they do
 * share these facts: how an action is represented, how often the observation is sampled, and where
 * the control boundary sits.
 */
export interface PolicyMetadata {
  /** The policy's name, as the checkpoint or adapter names it. */
  readonly name: string;
  /** The policy family. */
  readonly family: 'scripted' | 'imitation' | 'vla' | 'reasoning' | 'rl' | 'other';
  /** How the policy writes an action. */
  readonly action: {
    /** The action representation, from joint positions to a token stream. */
    readonly representation: 'joint-position' | 'joint-delta' | 'cartesian-pose' | 'cartesian-delta' | 'gripper' | 'token' | 'other';
    /** The action vector's dimension, or null when it is variable. */
    readonly dimension: number | null;
    /** How many control steps one inference covers. */
    readonly chunkSteps: number;
    /** The unit the action values are in. */
    readonly unit: string;
  };
  /** How the policy reads the world. */
  readonly observation: {
    /** The observation cadence in hertz, or null when the policy does not say. */
    readonly cadenceHz: number | null;
    /** The keys the policy expects, such as observation.images.overhead. */
    readonly keys: readonly string[];
    /** The flat shape after the keys, or null when the policy cannot state it. */
    readonly shape: readonly number[] | null;
  };
  /** Where control runs and who may approve it. */
  readonly control: {
    /** Whether inference is onboard, remote, or split. */
    readonly boundary: 'onboard' | 'remote' | 'hybrid';
    /** Whether this build has a person-supervised path or only an agent-approved one. */
    readonly trust: 'human-supervised' | 'agent-approved' | 'unknown';
    /** The latency budget in milliseconds, or null when none is declared. */
    readonly latencyBudgetMs: number | null;
  };
}

/** A loaded checkpoint, opaque to the adapter's caller. */
export interface LoadedPolicy {
  /** The adapter's handle for the loaded weights. */
  readonly handle: string;
  /** The device the policy runs on. */
  readonly device: string;
}

/** One observation the policy is asked to act on. */
export interface PolicyObservation {
  /** The observation values by key. */
  readonly values: Readonly<Record<string, readonly number[]>>;
}

/** A policy adapter loads a checkpoint and acts on one observation. */
export interface PolicyAdapter extends Adapter<PolicyErrorCode> {
  /** This adapter is a policy. */
  readonly kind: 'policy';
  /** The metadata a caller must read before the policy is used. */
  metadata(): PolicyMetadata;
  /** Load a checkpoint. */
  load(checkpoint: string): Promise<AdapterResult<LoadedPolicy, PolicyErrorCode>>;
  /** One inference. */
  act(policy: LoadedPolicy, observation: PolicyObservation): Promise<AdapterResult<readonly number[], PolicyErrorCode>>;
}

// Trainer -------------------------------------------------------------------------------------

/** The closed list of errors a trainer adapter can return. */
export type TrainerErrorCode = 'DRY_RUN_OOM' | 'RESUME_CHECKPOINT_CORRUPT' | 'UNPINNED_ENV_WARNING';

/** A trainer request, before the adapter composes the argv. */
export interface TrainerRequest {
  /** The project folder the command runs in. */
  readonly root: string;
  /** The command a person composed. */
  readonly command: string;
}

/** A trainer adapter plans, launches and resumes a fit. */
export interface TrainerAdapter extends Adapter<TrainerErrorCode> {
  /** This adapter is a trainer. */
  readonly kind: 'trainer';
  /** Compose the launch plan without running it. */
  plan(request: TrainerRequest): Promise<AdapterResult<LaunchPlan, TrainerErrorCode>>;
  /** Start the plan through the attempt record the product already keeps. */
  launch(plan: LaunchPlan): Promise<AdapterResult<AttemptRecord, TrainerErrorCode>>;
  /** Carry a checkpoint into a new plan. */
  resume(plan: LaunchPlan, checkpoint: string): Promise<AdapterResult<LaunchPlan, TrainerErrorCode>>;
}

// Evaluator -----------------------------------------------------------------------------------

/** The closed list of errors an evaluator adapter can return. */
export type EvaluatorErrorCode =
  | 'SUITE_TAMPERED'
  | 'NON_DETERMINISTIC_RESET'
  | 'INSUFFICIENT_TRIALS_FOR_CLAIM';

/** An evaluation request, over the two runs a paired result compares. */
export interface EvaluatorRequest {
  /** The folder the run reads. */
  readonly root: string;
  /** The candidate evaluation. */
  readonly candidate: string;
  /** The baseline evaluation. */
  readonly baseline: string;
}

/** An evaluator adapter runs the paired result and reads its estimate. */
export interface EvaluatorAdapter extends Adapter<EvaluatorErrorCode> {
  /** This adapter is an evaluator. */
  readonly kind: 'evaluator';
  /** Run the paired comparison through the existing pairing code. */
  evaluate(request: EvaluatorRequest): Promise<AdapterResult<PairedResult, EvaluatorErrorCode>>;
  /** The interval the result carries, or null when it has none. */
  estimate(result: PairedResult): Estimate | null;
}

// Compute -------------------------------------------------------------------------------------

/** The closed list of errors a compute adapter can return. */
export type ComputeErrorCode =
  | 'AUTH_FAILED'
  | 'QUOTA_OR_BUDGET_EXCEEDED'
  | 'HOST_UNREACHABLE'
  | 'ENV_HASH_MISMATCH';

/** One machine a job can run on. */
export interface ComputeTarget {
  /** A stable id within the project. */
  readonly id: string;
  /** The transport that reaches it. */
  readonly kind: 'local' | 'ssh' | 'slurm' | 'kaggle' | 'other';
  /** The hardware, in the words the target uses. */
  readonly hardware: string | null;
  /** The cost per hour in US dollars, or null when it is free or unknown. */
  readonly costPerHourUsd: number | null;
  /** The environment pin, such as a Docker digest or lockfile hash. */
  readonly environmentPin: string | null;
}

/** The state a compute job is in. */
export type ComputeJobState = 'queued' | 'running' | 'exited' | 'failed' | 'cancelled';

/** One job on a compute target. */
export interface ComputeJob {
  /** The target's job id. */
  readonly id: string;
  /** The target the job runs on. */
  readonly target: string;
  /** The job's state. */
  readonly state: ComputeJobState;
  /** The process exit code, or null while it runs or when none was seen. */
  readonly exitCode: number | null;
}

/** A compute adapter lists targets and submits, polls and cancels jobs. */
export interface ComputeAdapter extends Adapter<ComputeErrorCode> {
  /** This adapter is a compute target family. */
  readonly kind: 'compute';
  /** Every target this adapter can reach now. */
  targets(): readonly ComputeTarget[];
  /** Submit a job to one target. */
  submit(target: string, job: { readonly command: string }): Promise<AdapterResult<ComputeJob, ComputeErrorCode>>;
  /** Read a job back. */
  poll(job: string): Promise<AdapterResult<ComputeJob, ComputeErrorCode>>;
  /** Ask a job to stop. */
  cancel(job: string): Promise<AdapterResult<ComputeJob, ComputeErrorCode>>;
}

// Deployment ----------------------------------------------------------------------------------

/** The closed list of errors a deployment adapter can return. */
export type DeploymentErrorCode =
  | 'ESTOP_NOT_VERIFIED'
  | 'WATCHDOG_TIMEOUT'
  | 'LIMIT_VIOLATION_CLAMPED'
  | 'CONTROL_HZ_UNDERRUN';

/** One machine a policy can be deployed to. */
export interface DeploymentTarget {
  /** A stable id within the project. */
  readonly id: string;
  /** The transport to the machine. */
  readonly transport: 'ros2' | 'zenoh' | 'serial-can' | 'mock' | 'other';
  /** The physical joint limits this target declares. */
  readonly limits: readonly string[];
  /** The watchdog timeout in milliseconds, or null when none is declared. */
  readonly watchdogMs: number | null;
}

/** What a deployment preflight found. */
export interface DeploymentCheck {
  /** Whether the target may be deployed to at all. */
  readonly ready: boolean;
  /** Every reason, in sentences. */
  readonly sentences: readonly string[];
  /** Whether a physical E-stop was verified. */
  readonly estop: boolean;
}

/** The state a deployment is in. */
export type DeploymentState = 'validated' | 'approval-required' | 'running' | 'stopped' | 'rolled-back';

/** A deployment adapter validates, deploys and rolls back a policy. */
export interface DeploymentAdapter extends Adapter<DeploymentErrorCode> {
  /** This adapter is a deployment target. */
  readonly kind: 'deployment';
  /** Validate the target and the artifact before anything moves. */
  validate(target: DeploymentTarget, artifact: string): Promise<AdapterResult<DeploymentCheck, DeploymentErrorCode>>;
  /** Deploy, or refuse with the code that says why. */
  deploy(target: DeploymentTarget, artifact: string): Promise<AdapterResult<DeploymentState, DeploymentErrorCode>>;
  /** Roll the target back to the previous artifact. */
  rollback(target: DeploymentTarget): Promise<AdapterResult<DeploymentState, DeploymentErrorCode>>;
}
