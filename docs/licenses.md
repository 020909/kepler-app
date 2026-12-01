# Licences

Last updated: 1 December 2026. This inventory tracks licences separately from provenance: a file's
hash says where it came from, not what may be done with it. Running a tool in a subprocess is
isolation, not compliance.

| Track | Item | Licence | Evidence |
| --- | --- | --- | --- |
| Application code | Kepler itself (this repository) | private, Kyros Labs | repository ownership |
| Runtime | Electron | MIT | `node_modules/electron` |
| Runtime | React and React DOM | MIT | `package.json` |
| Runtime | Monaco Editor | MIT | `package.json` |
| Runtime | `yaml` | ISC | `package.json` |
| Runtime | `hyparquet` | MIT | `package.json` |
| Interface font | Geist and Geist Mono | SIL Open Font License 1.1 | `src/renderer/src/design/tokens.ts` |
| Robot model | SO-101 URDF and meshes (TheRobotStudio / Hugging Face) | Apache-2.0 | `fixtures/so101/LICENSE` |
| Simulator | MuJoCo | Apache-2.0 | Python dependency, not vendored in `src/` |
| Training stack | LeRobot | Apache-2.0 | Python dependency, not vendored in `src/` |
| Datasets | Any dataset opened from disk | the dataset's own terms | the dataset's `meta/info.json` and source page; not re-licensed by Kepler |
| Research fixtures | `fixtures/published/` | the published evaluation's own terms | verify before redistribution; the fixture README names the source |

## Conformance sources

`pnpm conformance` downloads these pinned revisions into `.cache/conformance/` (git-ignored, 644 MB
for the three trees on 1 December 2026) and checks the licence text before writing the manifest. They
are inputs for the B10 assertions, not files the application redistributes.

| Source | Pin | Licence | Evidence |
| --- | --- | --- | --- |
| MuJoCo Menagerie — Franka Panda, Unitree G1, Hello Robot Stretch | `79a68d43c43bf2a2b281495be4c0fe7759506db2` | Apache-2.0 | `.cache/conformance/mujoco-menagerie/LICENSE` |
| Universal Robots ROS 2 Description — URDF/Xacro | `0eb1a861f7772fceb38510d90fa2f98ec668070c` | BSD-3-Clause | `.cache/conformance/ur-ros2-description/LICENSE` |
| LeRobot `lerobot/pusht` — metadata and one episode | `7628202a2180972f291ba1bc6723834921e72c19` | MIT | dataset card, `license:mit` |

## Rules

- **Code, weights, meshes and datasets are separate tracks.** A repository's MIT licence on its
  training code does not license the checkpoint it produced or the robot mesh it links.
- **No dataset is redistributed by the application.** The generated demonstration set is produced
  locally; a dataset opened from disk stays where it is and is read under its own terms.
- **No vendor is approved by being executable.** A simulator or trainer licence is checked here
  before it is bundled, and the check is repeated when the pin moves.
- **The claim verifier is not a licence check.** `kepler verify` proves integrity and presence; it
  does not decide whether an artefact may be used.

This file is an inventory, not legal advice. Update it in the same commit that adds a dependency,
a model, a mesh set or a bundled dataset.
