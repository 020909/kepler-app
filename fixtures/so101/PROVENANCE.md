# The arm model

`so101_new_calib.urdf` and `LICENSE` are copied byte for byte from
TheRobotStudio's SO-ARM100 repository. Nothing in either file was edited.

| | |
|---|---|
| Robot | SO-101 follower arm (the SO-100's published successor) |
| Repository | https://github.com/TheRobotStudio/SO-ARM100 |
| Commit | `141aea7bcac2744d92998e30268c413202a56f96` (20 November 2026) |
| Path | `Simulation/SO101/so101_new_calib.urdf` |
| Licence | Apache-2.0, full text in `LICENSE` beside this file |
| Copied | the URDF and the licence |

The URDF is here so the joint table in
`src/renderer/src/stations/spatial/so101.ts` can be checked against the model it
claims to be rather than trusted: `tests/so101-urdf.test.ts` parses this file
and fails if the table and the file disagree by any digit. The mesh files the
URDF names are **not** vendored, because the viewport draws and casts against a
capsule proxy of each link, and a proxy is a different claim from a mesh.

The capsule radii and the moving jaw's length are this build's own numbers and
are marked as such in `so101.ts`. The joint origins, axes and limits are not.
