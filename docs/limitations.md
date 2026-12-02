# Limitations of the beta

These are limits, not bugs to be discovered later.

- **Simulation only.** No command reaches a physical robot. Every deployment surface is labelled simulated.
- **Unsigned.** The app is not notarised; macOS warns on first launch and the app cannot silently update.
- **Intel macOS.** The pinned MuJoCo is 3.4.0 for `darwin-x64`; 4.x has no wheel here. A dmg built on Apple Silicon is a different pin.
- **Kaggle only for training.** 30 GPU-hours a week and a 12-hour session cap. No SSH or Slurm backend yet.
- **One engine.** PyBullet cannot install on this machine, so the cross-simulator comparison is a MuJoCo solver variant, not a second engine.
- **No hardware bridge.** ROS 2 and a Linux edge runner are later.
- **Deploy has no screen.** The Deploy station is built and tested but takes a deployment record
  nothing in the app produces yet, so it is not mounted; the gate, the envelope and the watchdog
  behind it all run.
- **Two built surfaces have no door.** The Inspect station (`stations/inspect`) and the cross-sim
  panel (`stations/compare/CrossSimPanel`) are built, tested and driven by their own tests, and no
  station body renders either one yet. Their tests prove the component; nothing proves a person can
  reach it, and this page is where that difference is written down instead of implied.
- **A dead renderer is a dead window.** A renderer crash does not take the application down: the
  window and its main process stay up and a redacted `kind renderer` report is written under the
  profile's `crashes/`. But nothing reloads the page and nothing on screen says what happened, so a
  person is left with a window that will not redraw or answer, and the next launch comes up normally
  without mentioning it. `scripts/renderer-kill-drill.mjs` fails on exactly that; the launch gate
  row that depends on this sentence stays open.
- **A fixed lie does not clear.** The one-click fix writes the physical overlay and the preview
  shows the difference, but discovery does not read `.kepler/overlay.v1.yaml` back, so the finding
  stays on screen after the fix is applied.

`docs/capability-matrix.md` is the operation-by-operation status; a cell names a test or says not demonstrated.