/**
 * Every channel, in one place to import from.
 *
 * The handlers live in one module per group under `src/main/ipc/`, and this file is the facade that
 * keeps their names where they have always been: a lane that needs `CHANGE_COMPOSE` or
 * `registerAttemptIpc` imports it from here, exactly as before the split. Adding a channel means
 * writing it in its group's module and adding one `export *` line below — never editing a handler
 * another lane is also editing.
 */
export * from './ipc/actions.ts';
export * from './ipc/model-agent.ts';
export * from './ipc/account.ts';
export * from './code/register.ts';
export * from './ipc/adoption.ts';
export * from './ipc/operation-agent.ts';
export * from './ipc/overlay.ts';
export * from './ipc/panels.ts';
export * from './ipc/crash.ts';
export * from './ipc/diagnostics.ts';
export * from './update/register.ts';
export * from './feedback/register.ts';
export * from './ipc/consent.ts';
export * from './ipc/attempt.ts';
export * from './ipc/bisect.ts';
export * from './ipc/bundle-registry.ts';
export * from './ipc/change.ts';
export * from './ipc/claim.ts';
export * from './ipc/corpus.ts';
export * from './ipc/credential.ts';
export * from './ipc/data.ts';
export * from './ipc/dataset.ts';
export * from './ipc/designs.ts';
export * from './ipc/embodiment.ts';
export * from './ipc/env.ts';
export * from './ipc/experiment.ts';
export * from './ipc/events.ts';
export * from './ipc/fit.ts';
export * from './ipc/helpers.ts';
export * from './ipc/hub.ts';
export * from './ipc/hypothesis.ts';
export * from './ipc/intake.ts';
export * from './ipc/launch.ts';
export * from './ipc/loop.ts';
export * from './ipc/lanes.ts';
export * from './ipc/preflight.ts';
export * from './ipc/project.ts';
export * from './ipc/query.ts';
export * from './ipc/reconstruct.ts';
export * from './ipc/rehearsal.ts';
export * from './ipc/recorder.ts';
export * from './ipc/rig.ts';
export * from './ipc/run-sheet.ts';
export * from './ipc/sample.ts';
export * from './ipc/shelf.ts';
export * from './ipc/sim.ts';
export * from './ipc/spatial.ts';
export * from './ipc/search.ts';
export * from './ipc/suite.ts';
export * from './ipc/sweep.ts';
export * from './ipc/take-ledger.ts';
export * from './ipc/sync.ts';
export * from './ipc/takes.ts';
export * from './ipc/terminal.ts';
export * from './ipc/trial.ts';
export * from './ipc/verdict.ts';
export * from './ipc/vocabulary.ts';
export * from './ipc/workspace.ts';