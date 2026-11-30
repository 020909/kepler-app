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
import type { RemoteDriver, RemoteView } from '../../shared/remote.ts';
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
  /**
   * The checkpoint this fit continues from (spec 2.10), when a person resumed from the shelf.
   *
   * It travels to the kernel as `resume_from`, which is the only place a remote job can be told
   * where to start. Whether a kernel honours it is a fact about that kernel and not something this
   * application can promise, so the attempt records the request and the note says which cell it
   * came from rather than claiming the weights were loaded.
   */
  readonly resumeFrom?: string;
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
  private readonly driverFor: (request: FitRequest) => Promise<RemoteDriver>;
  private readonly secrets: () => Promise<readonly string[]>;
  /**
   * One launcher per target, built the first time somebody fits to it.
   *
   * The driver used to be fixed when the runner was constructed, which quietly took the choice away
   * from the person making it: the slug they typed decided the attempt's name and nothing else. A
   * driver per request is what makes "choose your target" mean what it says.
   */
  private readonly launchers = new Map<string, Promise<RemoteLauncher>>();
  /** What each attempt was asked to do, so its checkpoint can be found after the fact. */
  private readonly requests = new Map<string, FitRequest>();

  constructor(options: {
    readonly book: AttemptBook;
    readonly driverFor: (request: FitRequest) => Promise<RemoteDriver>;
    readonly secrets?: () => Promise<readonly string[]>;
  }) {
    this.book = options.book;
    this.driverFor = options.driverFor;
    this.secrets = options.secrets ?? (async () => []);
  }

  private launcher(request: FitRequest): Promise<RemoteLauncher> {
    const existing = this.launchers.get(request.slug);
    if (existing !== undefined) return existing;
    const built = Promise.all([this.driverFor(request), this.secrets()]).then(
      ([driver, secrets]) => new RemoteLauncher({ book: this.book, driver, secrets }),
    );
    this.launchers.set(request.slug, built);
    return built;
  }

  /** Every sighting this process holds, for a queue that shows one list across targets. */
  async sightings(): Promise<ReadonlyMap<string, RemoteView>> {
    const views = new Map<string, RemoteView>();
    for (const pending of this.launchers.values()) {
      for (const [attemptId, view] of (await pending).sightings()) views.set(attemptId, view);
    }
    return views;
  }

  /** Record, submit, return what is known. Nothing waits for the GPU. */
  async submit(attemptId: string, request: FitRequest): Promise<AttemptRecord> {
    this.requests.set(attemptId, request);
    const launcher = await this.launcher(request);
    return launcher.submit(
      attemptId,
      {
        env: 'gym_pusht/PushT-v0',
        episodes: request.episodes,
        seed: 1000,
        policy: 'expert',
        gpu: request.gpu,
        params:
          request.resumeFrom === undefined || request.resumeFrom === ''
            ? { epochs: request.epochs }
            : { epochs: request.epochs, resume_from: request.resumeFrom },
      },
      path.join(request.takes, attemptId),
      path.join(request.takes, attemptId, 'fit.json'),
    );
  }

  /**
   * One poll, against the target the attempt was submitted to.
   *
   * A poll is asked of every launcher this runner holds rather than of one of them, because a
   * person can be waiting on two fits to two kernels and the identity is what decides.
   */
  async poll(attemptId: string): Promise<AttemptRecord> {
    for (const pending of this.launchers.values()) {
      const launcher = await pending;
      if (launcher.sightings().has(attemptId)) return launcher.poll(attemptId);
    }
    /**
     * A submission the service refused never got a foreign id, so there is no job to ask about —
     * and the answer is the book's recorded refusal, not an exception that hides the reason.
     */
    if (this.requests.has(attemptId)) return this.book.read(attemptId);
    throw new Error(`${attemptId} is not a fit this application submitted, so there is nothing to ask about it`);
  }

  /** What an attempt was asked for, which is how its folder and episode count are known afterwards. */
  request(attemptId: string): FitRequest {
    const request = this.requests.get(attemptId);
    if (request === undefined) {
      throw new Error(`${attemptId} is not a fit this application submitted, so its folder is not known`);
    }
    return request;
  }

  /** The folder a fit's output lands in, from the request that asked for it. */
  folder(attemptId: string): string {
    return path.join(this.request(attemptId).takes, attemptId);
  }

  /** The checkpoint a finished fit collected, or null while it has not produced one. */
  async checkpoint(folder: string): Promise<string | null> {
    const { readdir } = await import('node:fs/promises');
    const names = await readdir(folder).catch(() => [] as string[]);
    return names.includes('checkpoint.json') ? path.join(folder, 'checkpoint.json') : null;
  }
}
