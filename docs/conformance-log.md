# Conformance log

Last run: 1 December 2026. Command: `pnpm conformance`. The harness downloads the pinned sources
from B9 into `.cache/conformance/`, checks licences, then runs the B10 assertions with
`scripts/conformance-assert.mjs` (`node --experimental-strip-types`). No vitest run reaches the
network.

## Results

| Case | Source | Observed |
| --- | --- | --- |
| Arm | Menagerie `franka_emika_panda` at `79a68d43…` | 9 MJCF worlds, `panda.xml` 11 bodies / 14 joints, names start `link0…` and `joint1…`, 160 files |
| Humanoid | Menagerie `unitree_g1` at `79a68d43…` | 7 MJCF worlds, `g1.xml` 30 bodies / 30 joints, names start `pelvis…` and `left_hip_pitch_joint…`, 128 files |
| Mobile | Menagerie `hello_robot_stretch` at `79a68d43…` | 2 MJCF worlds, `stretch.xml` 26 bodies / 39 joints, names start `base_link…` and `joint_right_wheel…`, 166 files |
| ROS 2 description | Universal Robots `Universal_Robots_ROS2_Description` at `0eb1a861…` | 8 Xacro unknowns, including `urdf/ur.urdf.xacro`; no robot is parsed statically; 34 files |
| Dataset | LeRobot `pusht` at `7628202a…` | one LeRobot dataset, 206 episodes, 10 fps; metadata, episode index and one data Parquet present |

The counts above were read by hand from the pinned files with `grep -o '<body name="[^"]*"'` and
`grep -o '<joint name="[^"]*"'`; the assertion script carries the same numbers in its comments.

## Assertions

- The scan finishes inside its bounds (`filesScanned > 0`, `seconds` under the default 5 s) and is
  not cancelled for a normal folder.
- An aborted signal returns `bounds.cancelled: true`.
- A one-file bound returns `cancelled: true`; the following full scan finds all 9 arm worlds again.
- An empty temporary folder returns no robots, worlds or datasets and is not a cancellation.
- Every entity and field carries a status, evidence and reason; an `unknown` or `error` has a
  non-empty reason.
- The SHA-256 tree digest is unchanged by the scan for the arm, UR and dataset cases.
- The UR Xacro stays an `unknown: executable-load`; the script does not pretend to expand it.

## Manual workarounds

- **Sparse checkout.** Menagerie is 644 MB on disk; the harness fetches the three named robot
  directories, not the whole registry. Each assertion scans its own subdirectory.
- **One dataset episode.** `lerobot/pusht` is fetched as `meta/info.json`, the episode-index Parquet
  and one data Parquet. Video and the other 205 episodes are not downloaded, so view/playback is
  not asserted here.
- **No Xacro execution.** The UR case asserts the static `unknown: executable-load`; it does not
  approve a worker or read a joint count from an unexpanded macro.
- **No source edits.** The cache is read-only during assertions; the tree digest is checked before
  and after. The only writes are the B9 downloads and `manifest.json` under `.cache/`.
- **Network.** The harness needs GitHub and Hugging Face. It is not part of the default suite; an
  offline lane would have to run the assertions against a pre-populated cache.

No manual workaround changed a source file or weakened a discovery bound.
