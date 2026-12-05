"""Camera frames stored as arrays, written with the real h5py and zarr, for Kepler's frame view.

    python scripts/fixtures/make-camera-array-fixtures.py fixtures/camera-arrays   (h5py, zarr<3)

robomimic.hdf5   data/demo_0, demo_1: obs/agentview_image and obs/robot0_eye_in_hand_image
                 (frames, 32, 32, 3) uint8, obs/robot0_joint_pos, actions; 20 Hz, no rate attribute
aloha/episode_0.hdf5   observations/images/cam_high (frames, 24, 32, 3), observations/qpos, action
pusht.zarr       data/img (frames, 16, 16, 3) uint8 beside data/state and data/action
Frame f of every camera has its first f pixels of row 0 white, so a test can tell which came back.
"""
import shutil
import sys
from pathlib import Path

import h5py
import numpy as np
import zarr

out = Path(sys.argv[1])
shutil.rmtree(out, ignore_errors=True)
out.mkdir(parents=True)


def frames(count, height, width):
    images = np.full((count, height, width, 3), 40, dtype=np.uint8)
    for f in range(count):
        images[f, 0, : min(f, width)] = 255
    return images


with h5py.File(out / "robomimic.hdf5", "w") as handle:
    data = handle.create_group("data")
    for demo, count in [("demo_0", 20), ("demo_1", 30)]:
        group = data.create_group(demo)
        group.create_dataset("actions", data=np.zeros((count, 7), dtype=np.float32))
        obs = group.create_group("obs")
        obs.create_dataset("robot0_joint_pos", data=np.zeros((count, 7), dtype=np.float32))
        obs.create_dataset("agentview_image", data=frames(count, 32, 32), compression="gzip")
        obs.create_dataset("robot0_eye_in_hand_image", data=frames(count, 32, 32)[:, ::-1])

(out / "aloha").mkdir()
with h5py.File(out / "aloha" / "episode_0.hdf5", "w") as handle:
    handle.create_dataset("action", data=np.zeros((60, 14), dtype=np.float32))
    observations = handle.create_group("observations")
    observations.create_dataset("qpos", data=np.zeros((60, 14), dtype=np.float32))
    observations.create_group("images").create_dataset("cam_high", data=frames(60, 24, 32), chunks=(1, 24, 32, 3))

root = zarr.group(zarr.DirectoryStore(str(out / "pusht.zarr")))
group = root.create_group("data")
group.array("img", frames(30, 16, 16), chunks=(8, 16, 16, 3))
group.array("state", np.zeros((30, 5), dtype=np.float32))
group.array("action", np.zeros((30, 2), dtype=np.float32))
root.create_group("meta").array("episode_ends", np.array([10, 30], dtype=np.int64))
print("wrote", sorted(p.name for p in out.iterdir()))
