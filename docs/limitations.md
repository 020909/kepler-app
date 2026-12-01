# Limitations of the beta

These are limits, not bugs to be discovered later.

- **Simulation only.** No command reaches a physical robot. Every deployment surface is labelled simulated.
- **Unsigned.** The app is not notarised; macOS warns on first launch and the app cannot silently update.
- **Intel macOS.** The pinned MuJoCo is 3.4.0 for `darwin-x64`; 4.x has no wheel here. A dmg built on Apple Silicon is a different pin.
- **Kaggle only for training.** 30 GPU-hours a week and a 12-hour session cap. No SSH or Slurm backend yet.
- **One engine.** PyBullet cannot install on this machine, so the cross-simulator comparison is a MuJoCo solver variant, not a second engine.
- **No hardware bridge.** ROS 2 and a Linux edge runner are later.
- **UI surfaces.** Evaluate and Deploy, the 3D overlays and the one-click fix are not built; the data and gates behind them are.

`docs/capability-matrix.md` is the operation-by-operation status; a cell names a test or says not demonstrated.