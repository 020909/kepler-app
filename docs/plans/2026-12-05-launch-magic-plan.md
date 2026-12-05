# Launch plan: three magic moments, no LeRobot face (5 Dec 2026, evening)

Owner's call: the public launch is a post on X and Reddit with a video; strangers DM for the beta. Kepler must make people say "no way" in the first minute, and it must not look like a LeRobot app (LeRobot is one adapter among many). Built autonomously while the owner is away; decisions below are mine, made the recommended way.

## What the research says (Reddit, 2025–2026; X needs a login, so not read)

- **Data triage** — "a teleop operator reaches for the wrong bin… every smoothness metric comes back perfect… the robot did the wrong thing smoothly. Automated scoring has one honest job: pointing your limited attention at the episodes most likely to contain a real problem" (r/computervision, Aug 2026; they built a FiftyOne plugin for MCAP only). "TFDS datasets vary wildly by modality… herding cats" (r/robotics, 36 points).
- **Evals** — "Anything below 50 rollouts, it's hard to trust the numbers, and above it's so hard to test all the checkpoints" (r/robotics, Aug 2026); top reply: rollouts are correlated, so the effective sample is smaller.
- **Checkpoints** — "What do you use to filter checkpoints before spending real robot time?" (r/robotics, Aug 2026).
- **Sim-to-real** — "Policies perform well in simulation but fail in the real world" (same 36-point thread); "Any sim benchmark that actually gives you a decent idea of real-robot performance?" (r/humanoidrobotics).

## The moments (in the launch video's order)

1. **"Here are the bad episodes, at the exact second."** Open any dataset (ROS 2, HDF5, RLDS, Zarr, LeRobot); Kepler ranks episodes worst first, and clicking a flag opens that episode's video and joints at the second the problem starts (hesitation, frozen joint, jerk, dropout, clipped command). One click writes a clean copy without them. *Needs: when each flag happens, and the jump.*
2. **"Stop testing, the answer is clear."** Two models on the same starts; Kepler stops when the paired rule decides and says how many episodes and GPU minutes it saved, with an interval that counts correlated rollouts honestly. Then the wall: the episodes only A solved beside the ones only B solved, as videos. *Needs: the saved-episodes line up front, and the wall.*
3. **"Your loss curve is lying."** While a run trains, Kepler tests each checkpoint on the task and draws loss and success on one chart; when loss keeps falling and success falls, it marks the checkpoint to keep. *Needs: the chart.*
4. (Held back until real-robot numbers exist) **"How much to trust your simulator."** Built (PPI, agreement); shown only with real data, never invented.

## The first impression

- **First launch asks one question:** "What do you work with?" — ROS 2, Isaac Lab / Isaac Sim, LeRobot, robomimic / LIBERO, Diffusion Policy / UMI, Open X-Embodiment / RLDS, openpi, GR00T, my own — tick any. Kepler also ticks what it found on disk. Home's examples, Data's example and the words follow the answer; nothing is hidden.
- **Home's examples by stack:** ROS 2 → open the ROS 2 recordings; Isaac → import Arena results / test a served model; LeRobot → the PushT model test; everyone → "find bad episodes in a dataset". The SO-101 "Grasp / Pick and place" demos stay reachable but leave the first row unless LeRobot is ticked; the "so101" chip shows only when a project uses a robot.

## Order of work

1. Onboarding question + stack-aware Home examples and chip (tests, captures).
2. Moment 1: flag times in the quality ranking (all formats), Data → Visualise at that second.
3. Moment 2: "decided after N of M, saved K episodes" line; the A-only / B-only video wall.
4. Moment 3: loss and success chart in Watch a run.
5. A result card (PNG) from Evaluate for posting.
6. Capture every changed screen in dark/light at both sizes, gate, full suite, push; update readiness.

Non-goals tonight: Apple Silicon dmg, signing, a public page (needs the owner's words), the sim-to-real demo without real data.

## Log

- Onboarding: first launch asks "What do you work with?" (nine stacks, ticked from the disk scan); Home's four cards follow the answer; SO-101 demos and the robot chip only for LeRobot or an open project; unanswered, Home is unchanged · f1ff08543
- Moment 1: every quality flag carries the second it starts ("Jerky at 2.6 s"); clicking opens Visualise on that episode with camera and joint playhead at that second · c7073afaf
- Moment 2: Evaluate's comparison shows "where they differ": the starts only one model solved, both videos side by side (real diffusion vs vqbet example: 10 and 14); early stops say what they saved · 5f46b1987
- Moment 3: Watch a run draws loss and task success per checkpoint on one chart; the divergence red, the best green ("keep step N") · facc773d2
- Save image: a 1200 × 675 PNG of a result or comparison with real frames · 92063c5bf
- Not done: a real training run with a TensorBoard log watched end to end for the video (the chart was checked with a fixture); the sim-to-real moment (needs real robot numbers).
