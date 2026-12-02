/**
 * The two things this beta does not ship, in the one phrase a person reads everywhere.
 *
 * The owner asked for "coming soon" on the second engine and on cloud models, and the words have to
 * be the same in the window and in the documents: a screenshot and a page that say it differently is
 * the drift this file exists to prevent. The surfaces import these labels and `tests/coming-soon`
 * reads the same file, so the phrase is one literal rather than five copies of it.
 *
 * Each label carries what it waits on. "Coming soon" with no reason is the softening the claim
 * rules in `docs/claims.md` forbid, so the clause beside it is the measured absence, never a date:
 * a schedule would be a promise this repository cannot keep.
 */
export const COMING_SOON = 'coming soon';

/**
 * The second engine. The comparison a person can run today is one MuJoCo model under two solver
 * configurations; the true two-engine comparison is the thing that is not here, and the clause is
 * the probe's own result rather than an estimate.
 */
export const SECOND_ENGINE_COMING_SOON = `second engine: ${COMING_SOON} — PyBullet has no macOS wheel for the Python 3.11 this build pins (docs/probes.md, K0.9)`;

/** Cloud models. The clause is the absence a person meets: no key arrives with the beta. */
export const CLOUD_MODELS_COMING_SOON = `cloud models: ${COMING_SOON} — this beta ships no cloud key`;
