# Licences

Last updated: 6 December 2026. This inventory tracks licences separately from provenance: a file's
hash says where it came from, not what may be done with it. Running a tool in a subprocess is
isolation, not compliance.

| Track | Item | Licence | Evidence |
| --- | --- | --- | --- |
| Application code | Kepler itself (this repository) | private, Kyros Labs | repository ownership |
| App icon | Kepler's own mark, set on a `#0A0A0A` squircle and rendered from `design/logo/kepler-logo.svg` by `scripts/icon.mjs` (no third-party art) | private, Kyros Labs | `build/icon.icns` (16–1024), `build/icon.ico` (16–256), `src/renderer/public/favicon.ico` (16, 32); sizes recorded in `docs/design/logo/icon.probe.txt` |
| Runtime | Electron | MIT | `node_modules/electron` |
| Runtime | React and React DOM | MIT | `package.json` |
| Runtime | Monaco Editor | MIT | `package.json` |
| Runtime | `yaml` | ISC | `package.json` |
| Runtime | `@modelcontextprotocol/sdk` 1.32.2, pinned exactly | MIT | `package.json`; `node_modules/@modelcontextprotocol/sdk/package.json` read on 3 December 2026 |
| Runtime | `hyparquet` | MIT | `package.json` |
| Runtime | `@mcap/core` 2.4.0, `@mcap/nodejs` 1.1.1, `@mcap/support` 1.1.1 (MCAP reading, K31) | MIT | `node_modules/@mcap/*/package.json` read on 5 December 2026 |
| Runtime | `@foxglove/rosmsg` 5.0.5, `@foxglove/rosmsg2-serialization` 3.1.2 (ROS 2 message decoding, K31) | MIT | `node_modules/@foxglove/*/package.json` read on 5 December 2026 |
| Runtime | `h5wasm` 0.10.3 (HDF5 reading, K31). Software developed by the National Institute of Standards and Technology (NIST), used unmodified | NIST licence statement (public service; keep the notice, acknowledge NIST) | `node_modules/h5wasm/LICENSE.txt` read on 5 December 2026 |
| Job code | Wire format of the openpi and Isaac GR00T policy clients, re-implemented in `sim/kepler_policy_eval.py` (K31) | Apache-2.0 (openpi; NVIDIA Isaac-GR00T) | `openpi_client/msgpack_numpy.py`, `websocket_client_policy.py`; `gr00t/policy/server_client.py`, read on 5 December 2026 |
| Interface font | Geist and Geist Mono | SIL Open Font License 1.1 | `src/renderer/src/design/tokens.ts` |
| Icons | Lucide, nine paths vendored (refresh, close, settings, folder, file, caret-right, caret-down, check, play) | ISC, Copyright (c) 2026 Lucide Icons and Contributors | `src/renderer/src/components/kit/icons.tsx`; the licence text read at `https://raw.githubusercontent.com/lucide-icons/lucide/main/LICENSE` on 2 December 2026 |
| Icons | The four Lucide paths that come from Feather — `close` (`x`), `check`, `caret-right` (`chevron-right`), `caret-down` (`chevron-down`) | MIT, Copyright (c) 2013-present Cole Bemis | the same file, under the "Lucide icons derived from the Feather project" list in that LICENSE |
| Icons | `lucide-react` 0.564.0, the full Lucide set as React components, used by the K25 screens | ISC, Copyright (c) 2026 Lucide Icons and Contributors (Feather-derived icons MIT, Copyright (c) 2013-present Cole Bemis) | `package.json`; `node_modules/lucide-react/LICENSE` |
| UI recipe | T3 Code's composer, surface and sidebar recipe (translucent ink outlines, top highlight, pill controls, thread layout), re-expressed in Kepler's tokens; no file copied verbatim | MIT, Copyright (c) T3 Tools Inc. — `pingdotgg/t3code`, read 2 December 2026 | `src/renderer/src/stations/loop/loop.css`, `src/renderer/src/components/empty-state.css`, `src/renderer/src/shell.css` |
| UI components | T3 Code's `components/ui` primitives (button, select, menu, tooltip, switch, kbd, badge, separator, input, textarea, popover, toggle, toggle-group and their helpers), copied and resolved to Kepler's tokens; settings layout ported from `settingsLayout.tsx` and `SettingsGroup.tsx` | MIT, Copyright (c) 2026 T3 Tools Inc. — notice in `src/renderer/src/components/ui/NOTICE.md` | `src/renderer/src/components/ui/` |
| UI dependencies | `@base-ui/react`, `class-variance-authority`, `tailwind-merge`, the libraries T3 Code's components are built on | MIT | `package.json` |
| UI recipe | Magic UI's Magic Card cursor spotlight, re-implemented without `motion` in A3 neutrals | MIT, Magic UI — magicui.design/r/magic-card, read 2 December 2026 | `src/renderer/src/design/spotlight.ts`, `spotlight.css` |
| UI recipe | OpenHands' home launcher (launcher chips under the composer, a 220 px recommended rail of cards) | MIT, Copyright (c) 2025 OpenHands contributors — `OpenHands/openhands`, read 2 December 2026 | `src/renderer/src/stations/loop/` |
| UI recipe | OpenHands' sidebar getting-started checklist | MIT, Copyright (c) 2025 OpenHands contributors | `src/renderer/src/components/Rail.tsx`, `shell.css` |
| UI recipe | OpenWork's inset content panel and AI Providers list (status dot, one action per row) | MIT, Copyright (c) 2026 Different AI — `different-ai/openwork`, outside `/ee`, read 2 December 2026 | `src/renderer/src/shell.css`, `src/renderer/src/components/ModelRow.tsx` |
| UI recipe | T3 Code's work log: one line per step, no per-step time, one total for the turn | MIT, Copyright (c) 2026 T3 Tools Inc. (code only; T3's name, logo and trade dress are not used, per its TRADEMARK.md) | `src/renderer/src/stations/loop/` |
| Robot model | SO-101 URDF and meshes (TheRobotStudio / Hugging Face) | Apache-2.0 | `fixtures/so101/LICENSE` |
| Simulator | MuJoCo 3.4.0 (the `darwin-x64` pin in `src/shared/environment.ts`; 4.x has no Intel macOS wheel, per `docs/probes.md`) | Apache-2.0 | Python dependency, not vendored in `src/` |
| Training stack | LeRobot | Apache-2.0 | Python dependency, not vendored in `src/` |
| Datasets | Any dataset opened from disk | the dataset's own terms | the dataset's `meta/info.json` and source page; not re-licensed by Kepler |
| Bundled dataset | `examples/datasets/sample-pusht/` — 206 PushT episodes (parquet rows and camera mp4s) used by the first-launch sample | MIT | `examples/datasets/sample-pusht/LICENSE` (full notice), `README.md` (`license: mit`), copied from `lerobot/pusht`; the shipped `meta/info.json` is LeRobot v3 |
| Research fixtures | `fixtures/published/` | the published evaluation's own terms | verify before redistribution; the fixture README names the source |

## Conformance sources

`pnpm conformance` downloads these pinned revisions into `.cache/conformance/` (git-ignored, 670 MB
for the four trees on 1 December 2026) and checks the licence text before writing the manifest. They
are inputs for the B10 assertions, not files the application redistributes.

| Source | Pin | Licence | Evidence |
| --- | --- | --- | --- |
| MuJoCo Menagerie — Franka Panda, Unitree G1, Hello Robot Stretch, Bitcraze Crazyflie 2 | `79a68d43c43bf2a2b281495be4c0fe7759506db2` | Apache-2.0 | `.cache/conformance/mujoco-menagerie/LICENSE` |
| Universal Robots ROS 2 Description — URDF/Xacro | `0eb1a861f7772fceb38510d90fa2f98ec668070c` | BSD-3-Clause | `.cache/conformance/ur-ros2-description/LICENSE` |
| LeRobot `lerobot/pusht` — metadata and one episode | `7628202a2180972f291ba1bc6723834921e72c19` | MIT | dataset card, `license:mit` |
| LeRobot `lerobot/pusht` — the bundled sample's 206 episodes | read from `kepler-refs/beta-data/lerobot-v3-pusht` on 6 December 2026 | MIT | dataset card, `license:mit`; `examples/datasets/sample-pusht/README.md` |

## Planned dependencies, pinned before they are installed

These are named in the plan and probed in K0, but none is imported by the application yet. The pin and the
licence are recorded now so a later chunk installs the version this file describes rather than whatever the
index serves that night. The state column says whether the probe in `docs/probes.md` could install it.

| Dependency | Pin | Licence | Why | State |
| --- | --- | --- | --- | --- |
| pybullet | `3.2.7` | zlib | the second engine over URDF, ADR-004 and K8 | **not installed**: no macOS `cp311` wheel in any of the 220 PyPI releases, and the sdist build fails in its bundled zlib on this SDK |
| trimesh | `5.2.2` | MIT | mesh bounds and scale checks in the MJCF parser, K1 | not installed; `pip` metadata read on 1 December 2026 |
| onnx | `1.23.2` | Apache-2.0 | policy graph inspection for the policy adapter, K10 | not installed; licence read from `onnx/onnx` on 1 December 2026 |
| onnxruntime | `1.32.0` | MIT | running an exported policy through the adapter, K10 | not installed; `pip` metadata read on 1 December 2026 |
| axe-core | `4.14.1` | MPL-2.0 | the accessibility gate in K17 | dev dependency in `package.json`; the pass is `tests/axe-surfaces.test.tsx` and `scripts/axe-a11y.mjs`, recorded in `docs/accessibility.md` |

A dependency whose licence cannot be read is not installed, and a dependency that is not installed has no
row claiming otherwise. The pybullet row is the one that matters: the plan's risk table predicted it might
not install on Intel macOS, and K0 found that it does not.

## Rules

- **Code, weights, meshes and datasets are separate tracks.** A repository's MIT licence on its
  training code does not license the checkpoint it produced or the robot mesh it links.
- **One dataset is redistributed: the MIT PushT sample.** `examples/datasets/sample-pusht/` ships
  with the app so a first launch can open a populated dataset offline; its licence and source are in
  its README and in this inventory. Every other dataset opened from disk stays where it is and is
  read under its own terms.
- **No vendor is approved by being executable.** A simulator or trainer licence is checked here
  before it is bundled, and the check is repeated when the pin moves.
- **The claim verifier is not a licence check.** `kepler verify` proves integrity and presence; it
  does not decide whether an artefact may be used.

This file is an inventory, not legal advice. Update it in the same commit that adds a dependency,
a model, a mesh set or a bundled dataset.

- **Isaac Lab-Arena results format** (NVIDIA, Apache-2.0): Kepler reads the `episode_results*.jsonl` files Arena writes; no Arena code is copied or shipped.

- **Zarr format 2, Blosc and LZ4 block formats**: Kepler reads them with its own code (src/main/data/zarr.ts); zstd and zlib come from Node's zlib. The test fixtures were written by zarr (MIT) and numcodecs (MIT) through scripts/fixtures/make-zarr-fixtures.py; neither is shipped.

- **TensorBoard event files and W&B run files**: read with Kepler's own code (src/main/train/training-logs.ts): TFRecord framing and the tensorflow.Event message; W&B's record log and wandb_internal history items. No TensorFlow, TensorBoard or wandb code is copied or shipped; fixtures were written by tensorboardX (MIT) and wandb (MIT) offline through scripts/fixtures/make-training-log-fixtures.py, with no account and no machine details.
