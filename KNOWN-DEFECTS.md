# Known defects

Every line here is something I could not measure, not something I did not get to. Where
a number is missing, the reason is given instead of a guess.

## Nothing identifies the weights an evaluation scored

A LeRobot evaluation directory holds `per_episode`, `aggregated` and `video_paths` and
nothing else. `eval_info.json` is written from that dict and no other; `config.json` beside
it is the **policy's** constructor config; `train_config.json` names the training output
directory, not the checkpoint inside it. The only step number in the record is inside a
video path's directory name, which is a launcher convention, not an identity.

Consequence: two evaluations can be proven to share a seed range, and cannot be proven to
share weights. The brief says "the same sample", never "the same checkpoint". The fossil
index carries a nullable `checkpoint_id` that is always null for current formats, so the
next person does not repeat the search.

## The video half of episode identity is unproven

`hashEpisode` hashes the files that carry an episode, including its camera video. E1 owns
that download and it has not landed, so the test that hashes a full episode is written and
skipped, and there are three skips in the suite because of it. The data-only path is
proven on the real `pusht` chunk.

## 600 megapixels a second is the spec's measurement, not mine

The governor's budget is the spec's part 1.11 figure. It is not re-measured on this
machine; the wall's own decode rate is measured and inside it. A number that came from a
document says so.

## The repair action has never been used by a person

Twenty hand written cases produce two offers and two closures. Two offers cannot retire an
action, so the acceptance line reads *offered 2 of 20, too few to judge*. The demotion
sentence is proven on a synthetic twenty. Whether the action survives contact with a real
model and a real engineer is the model pass's question, and it has not run.

## `libero` lists 378 entries and ingests 377 data chunks

Every episode's file exists and every frame tiles, so this is a listing artefact rather
than a missing file. Unconfirmed, and it is recorded rather than smoothed over.

## The dmg is unsigned

Consequence: a first launch needs one trip through System Settings → Privacy & Security, or
one `xattr -dr com.apple.quarantine`. `INSTALL.md` says so plainly. A signature needs an
Apple developer account and there is no budget for one in this round.

## Packaging copies the whole runtime dependency tree

379 MB in the dmg, because pnpm links package names into `.pnpm` and a bundle without it
ships symlinks pointing at nothing — which is how the first packaged build hung on its
first native require. A production bundle would prune this. It is not pruned tonight
because pruning is where a bundle silently loses the one module that matters.

## The shipped rollout controller does not solve PushT

The runner starts, steps, and writes a take per episode, but the hand written controller that
ships with it reaches **0.384 of the goal zone at best** and has not once crossed the 95 %
threshold, so `success` reads false for every episode of `pnpm demo:rollout` (0 of 3). The
success flag itself is the environment's own `is_success`, read from the step's info and carried
into the take, so the plumbing is real; what is absent is a policy that gets there. A learned
policy replaces the controller inside `sim/rollout.py` without touching the protocol, the take
shape, or the launcher.

Two things this cost, in case the next person writes another controller: PushT's action space is
an **absolute position** in arena coordinates (`Box(0, 512, (2,))`), not a normalised velocity, so
a controller returning values in `[-1, 1]` drives the agent into a corner and the block never
moves — which reads exactly like a broken environment. And the agent pushes only what is in
front of it in the direction it is travelling, so a controller that orbits too close shoves the
block away from the goal instead of toward it.
