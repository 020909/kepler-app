# Limitations of the beta

These are limits, not bugs to be discovered later.

- **Simulation only.** No command reaches a physical robot. Every deployment surface is labelled simulated.
- **Unsigned.** The app is not notarised; macOS warns on first launch and the app cannot silently update.
- **Intel macOS.** The pinned MuJoCo is 3.4.0 for `darwin-x64`; 4.x has no wheel here. A dmg built on Apple Silicon is a different pin.
- **Kaggle is the proven training path.** 30 GPU-hours a week and a 12-hour session cap. SSH and Slurm paths exist but were tested only against stand-ins, not on a real lab machine.
- **Compare's card and report are copies, not a second receipt.** A finished paired result can save a 2× PNG and a standalone HTML report beside Copy report, and a shipped example or shared result writes that report under the user data folder instead of into the read-only bundle. The signed report, when the setup is verified, remains the thing a third party checks offline; the PNG and HTML carry the same caveat but are not themselves signed.
- **A stand-in badge is a limit, not a clearance.** Deploy, Record, SSH/Slurm, GR00T, ROS 2, Newton and Cosmos all wear the same `Stand-in tested · Unverified on hardware` badge because each was exercised against a mock, a fixture or a simulator. Seeing the badge means the surface is inspectable and its refusal is honest; it does not mean a physical robot, lab GPU box or cluster has run it.
- **One engine, and the second one is coming soon.** PyBullet cannot install on this machine, so the cross-simulator comparison is a MuJoCo solver variant, not a second engine, and the panel says both things on one line. The real two-engine comparison is **coming soon**: PyBullet publishes no macOS wheel for the Python 3.11 this build pins and its source build dies in its own zlib (`docs/probes.md`, K0.9), so it waits on a wheel or on the Linux CPU run ADR-004 names.
- **Cloud models are coming soon.** The cloud providers (Anthropic, OpenAI, OpenRouter, Gemini, NVIDIA NIM) are labelled coming soon and stay off by default; turning on **Allow cloud calls** in Settings > Privacy lets the agent use one with your own key, and this beta ships no key of its own. Until a model answers, on this machine or with your key, the agent pane runs as a script and says so.
- **No hardware bridge.** ROS 2 and a Linux edge runner are later.
- **Deploy cannot be armed without a policy, and this beta cannot load one.** The Deploy station is
  built and tested and it is mounted, as the Train station's second view, where it draws the target,
  the envelope, the checklist, the dry run and the stop. Its two closed rows now say why in their own
  sentences rather than reporting an absence. Compatibility reads *no policy is loaded, and this beta
  has no way to load one, so there is nothing to check against this target*: the report itself is
  computed by `compatibility()` in `src/main/deploy/envelope.ts` from a policy's own IO contract the
  moment a project has one, and nothing in the bridge carries a policy — `exportPolicy` is reached
  only by its own gate. The dry run reads *a dry run needs a policy to speak to the mock controller
  and a run to sample its latency; this project has neither, so no commands were computed*, and that
  refusal is correct: it reports the controller's measured latency, so a project with no run has no
  number to print and this surface does not invent one. The arm button stays `disabled` and the stop
  reads *HALT (nothing is armed)*. The latch behind it is real — one keydown listener for the
  window's life (`tests/deploy-station.test.tsx` counts it) and a hundred halts under 50 ms
  (`tests/deploy-gate.test.ts`) — and `docs/captures/deploy-halt-1280x800.png` is a picture of it
  taken from a **fixture**, labelled as one on the frame and in its probe, not a person reaching it.
  Driven through the reducer with a policy and a run's samples the whole chain runs, acknowledge →
  validate → dry run → arm → halt, which is what `tests/deploy-arm-chain.test.tsx` holds.
- **One built surface has no door, and three have one now.** The cross-sim panel, the attribution
  panel and the physical diff were built and unreachable; each is now drawn inside a station that a
  person already opens — the cross-simulator in Replay beside the divergence ledger, the attribution
  panel under the same ledger, the physical diff in Code's Change view — and each has a frame with a
  probe beside it in `docs/captures/` (`cross-sim-1280x800`, `attribution-1280x800`,
  `physical-1280x800`). What they still cannot do is start themselves: the cross-simulator needs an
  interpreter that imports MuJoCo and says so when there is none, the attribution panel is handed the
  two step logs a window names rather than picking from a folder, and the physical diff fills from a
  proposal against an `.xml` model. **The Inspect station (`stations/inspect`) now has a real door**: a
  Data row opens it in a dialog that plays the episode's own camera, draws its joint plot, and puts a
  frame/time cursor over both with gaps marked in the timeline. A LeRobot folder reads its index,
  parquet rows and camera spans; a ROS 2 bag, HDF5, RLDS or Zarr folder opens through the
  format-neutral signal reader and shows one recorded camera frame at the cursor. A folder whose
  signals cannot be read still says why instead of drawing empty panes. It cannot reach an episode
  from the rail on its own: it is a dialog over Data, not a station body. **Nearest demonstrations replay side by side.** The panel orders the folder's other
  episodes by distance and reports signed mean differences across state and action dimensions as
  `d0`, `d1` and so on; the files carry no joint names here. One shared scrubber runs the suspect and
  the selected demo on the same fraction of their own episodes, with the resampled paths overlaid
  (solid query, dashed demo, shaded most-different dimension). The paths are resampled to 64 points,
  not frame-aligned, and the frame counts can differ; the panel says both. It cannot say which
  demonstrations trained a policy, so every other episode is treated as training data.
  **The freeze check is sampled and lives where the video is.** "Check for frozen video" sits in the
  episode span player, not on the Cameras wall, because that is the only surface holding a decoded
  video; it reads about one frame a second (at most 60) with a 32×18 pixel hash and reports same-frame runs as a
  sampled observation. A camera that only freezes between samples is missed, and the button is
  started by a person rather than run on every import.
  Also unchanged: the two captures of the attribution panel and the physical
  diff are of fixtures — a recorded step-log pair and two committed models — labelled as such on the
  frame and in the probe, because no physics run has left a step log on this machine.
- **A renderer that dies is reloaded; a window that keeps dying is not.** A renderer crash does not
  take the application down. The window and its main process stay up, a redacted `kind renderer`
  report is written under the profile's `crashes/`, the window that lost its renderer is reloaded,
  and the reloaded page carries one sentence naming the crash and the report
  (`src/main/crash/recovery.ts`, `tests/crash-renderer-recovery.test.ts`). Two reloads inside a
  minute are allowed; a third death in that minute stops the reloading rather than reload in a loop,
  and from then on the window stays dead until Kepler is reopened — the next launch prints the same
  sentence instead of opening as if nothing happened. Proved on the dmg built from the tree now at
  `86f9061a3`: `scripts/renderer-kill-drill.mjs` 11 of 11, the page reading back as station `loop`
  872 ms after the `SIGKILL`, the recovery sentence naming `crashes/crash-1ea6140efab5.txt`, two
  hidden window loads with `visible false`, and the relaunch on the same profile printing the
  renderer sentence with safe mode off. The limit is the third death: nothing repaints after it.
- **A fixed lie clears only for the exact declaration.** Discovery reads `.kepler/overlay.v1.yaml`
  back on every scan, so a finding the overlay settles — the same target file and the same joint
  declared in degrees, or the same link and mesh scaled — is not reported again, and an undo brings
  it back (`readPhysicalOverlay`, `tests/overlay-read.test.ts`). The limit is the match: a hand edit
  that renames the file, joint or mesh, or a finding with no safe automated fix, is still reported.
  An overlay that cannot be read is not applied; the scan adds an `OVERLAY_UNREADABLE` warning
  naming `.kepler/overlay.v1.yaml` rather than ignoring it.

## How a screenshot is taken on this machine

A picture is evidence only with the page's own reading of the same moment beside it, and getting a
picture at all took three measurements. `scripts/capture-surface.mjs` is built from them; every
capture writes a PNG and a `.probe.txt` in the same tick, and refuses to write either if the frame
and the probe disagree.

- **A hidden window does not composite.** `screencapture` is refused in this session, and
  `capturePage()` on a window that was created hidden returns whatever frame the compositor last
  had — on a build that never showed, nothing. That is where the black PNGs came from.
- **An offscreen window's `paint` event is the frame.** `webPreferences: { offscreen: true }` renders
  through software and hands each frame to a `paint` listener, and that image is only valid inside
  the callback: holding the reference and converting it later returns one frame for every scene.
  Taking the PNG in the handler gives real pixels at exactly the size asked for, with
  `force-device-scale-factor=1` keeping 1280x800 from becoming 2560x1600 on a Retina display.
- **One window is one picture.** An offscreen window stops delivering new pixels after its first few
  frames while its paint events keep firing: a background flipped to red and then to green produced
  byte-identical frames both times, and a resize did not renew it. So a scene gets its own window,
  painting is held with `stopPainting` until the scene's clicks have landed, and the first frame
  after `startPainting` is the one written.

    ~/.capy/work/kepler-mutex.sh l10-captures npx electron scripts/capture-surface.mjs docs/captures

`docs/captures/` holds the frames and their probes; `tests/captures-paired.test.ts` fails when a PNG
has no probe, when the probe's size disagrees with the PNG's own header, or when a frame photographed
a page with no rows and no text.

`docs/capability-matrix.md` is the operation-by-operation status; a cell names a test or says not demonstrated.
