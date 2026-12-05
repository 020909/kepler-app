/**
 * K31: a cluster run by Slurm, reached through its login node over SSH. The job is the same file;
 * `sbatch` queues it on the partition with the GPUs and time limit given, `squeue` says whether it is
 * waiting or running, and `sacct` says how it ended when it left the queue without its manifest.
 */
export interface SlurmOptions {
  readonly partition: string;
  /** GPUs per job, 0 to 8; 0 asks for none. */
  readonly gpus: number;
  /** Slurm's own time format: minutes, `H:MM:SS`, or `D-HH:MM`. */
  readonly time: string;
  readonly account?: string | null;
}

const SLURM_NAME = /^[\w.-]{1,64}$/;
const SLURM_TIME = /^(?:\d{1,5}|\d{1,3}:\d{2}(?::\d{2})?|\d{1,2}-\d{1,2}(?::\d{2}){0,2})$/;

export function slurmRefusal(options: SlurmOptions): string | null {
  if (!SLURM_NAME.test(options.partition)) return `"${options.partition}" is not a Slurm partition name Kepler will pass`;
  if (!Number.isInteger(options.gpus) || options.gpus < 0 || options.gpus > 8) return 'GPUs per job must be a whole number from 0 to 8';
  if (!SLURM_TIME.test(options.time)) return `"${options.time}" is not a Slurm time limit: give minutes, H:MM:SS or D-HH:MM`;
  if (options.account !== undefined && options.account !== null && options.account !== '' && !SLURM_NAME.test(options.account)) return `"${options.account}" is not a Slurm account name Kepler will pass`;
  return null;
}
