/**
 * Starting a fit from the application, and asking about it afterwards.
 *
 * A fit is a job like a rollout: it has a command or a submission, an identity minted before
 * anything is sent, a bill, and a way to be followed. What it does not have is a live process when
 * it runs on somebody else's GPU, which is why this goes through the remote launcher and why every
 * answer here carries when it was last seen rather than pretending silence is progress.
 *
 * Nothing here bundles a policy or a dataset: the request names the folder the takes live in and how
 * long to fit, and the kernel does the work with the same `sim/train.py` the bundle ships.
 */
import path from 'node:path';
import type { AttemptRecord } from '../../shared/attempt.ts';
import type { RemoteDriver } from '../../shared/remote.ts';
import type { AttemptBook } from '../attempts/index.ts';
import { RemoteLauncher } from '../remote/index.ts';

export interface FitRequest {
  /** Where the takes are, on the machine that will do the fitting. */
  readonly takes: string;
  readonly episodes: number;
  readonly epochs: number;
  /** The kernel slug to push to, `owner/name`. */
  readonly slug: string;
  /** A GPU costs a person's quota, so it is asked for explicitly. */
  readonly gpu: boolean;
}

/** What a fit costs, stated before it is submitted. */
export interface FitBill {
  readonly episodes: number;
  readonly epochs: number;
  /** Samples the fit will see, from the takes the request names. */
  readonly samples: number;
  /** The sentence a person reads before pressing submit. */
  readonly sentence: string;
}

/** The identity a fit is given before anything is sent, so a refusal still leaves a name behind. */
export function fitAttemptId(request: FitRequest, minted: string): string {
  return `fit-${request.slug.split('/').pop() ?? 'kernel'}-${minted}`;
}

export class FitRunner {
  private readonly book: AttemptBook;
  private readonly driver: () => Promise<RemoteDriver>;
  private readonly ready: Promise<RemoteLauncher>;

  constructor(options: {
    readonly book: AttemptBook;
    readonly driver: () => Promise<RemoteDriver>;
    readonly secrets?: () => Promise<readonly string[]>;
  }) {
    this.book = options.book;
    this.driver = options.driver;
    /** The secrets are read once, before the first submission, and never stored in a record. */
    this.ready = Promise.all([this.driver(), (options.secrets ?? (async () => []))()]).then(
      ([driver, secrets]) => new RemoteLauncher({ book: this.book, driver, secrets }),
    );
  }

  /** Record, submit, return what is known. Nothing waits for the GPU. */
  async submit(attemptId: string, request: FitRequest): Promise<AttemptRecord> {
    const launcher = await this.ready;
    return launcher.submit(
      attemptId,
      {
        env: 'gym_pusht/PushT-v0',
        episodes: request.episodes,
        seed: 1000,
        policy: 'expert',
        params: { epochs: request.epochs },
      },
      path.join(request.takes, attemptId),
      path.join(request.takes, attemptId, 'fit.json'),
    );
  }

  async poll(attemptId: string): Promise<AttemptRecord> {
    return (await this.ready).poll(attemptId);
  }

  /** The checkpoint a finished fit collected, or null while it has not produced one. */
  async checkpoint(folder: string): Promise<string | null> {
    const { readdir } = await import('node:fs/promises');
    const names = await readdir(folder).catch(() => [] as string[]);
    return names.includes('checkpoint.json') ? path.join(folder, 'checkpoint.json') : null;
  }
}
