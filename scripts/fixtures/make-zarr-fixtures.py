"""Write the Zarr fixtures Kepler's reader is tested against, with the real zarr and numcodecs.

    python scripts/fixtures/make-zarr-fixtures.py fixtures/zarr      (zarr<3, numcodecs)

pusht.zarr          Diffusion Policy's ReplayBuffer layout: data/action, data/state, data/keypoint,
                    data/img and meta/episode_ends, zarr's default compressor (Blosc lz4, byte shuffle)
umi.zarr.zip        UMI's layout in a ZipStore: robot0_eef_pos, robot0_eef_rot_axis_angle,
                    robot0_gripper_width, no action array
codecs.zarr         one array per codec Kepler reads: blosc zstd, blosc zlib, zlib, none
blosclz.zarr        a codec Kepler refuses by name
Episode 1 of pusht holds still for its second half, so the quality ranking has something to find.
"""
import json
import shutil
import sys
from pathlib import Path

import numcodecs
import numpy as np
import zarr

out = Path(sys.argv[1])
shutil.rmtree(out, ignore_errors=True)
out.mkdir(parents=True)
rng = np.random.default_rng(7)
ends = np.array([40, 90, 130], dtype=np.int64)
n = int(ends[-1])

t = np.arange(n, dtype=np.float32)
action = np.stack([200 + 80 * np.sin(t / 7), 250 + 60 * np.cos(t / 9)], axis=1).astype(np.float32)
action[65:90] = action[65]  # episode 1 freezes halfway
state = np.concatenate([action + rng.normal(0, 1, action.shape).astype(np.float32), rng.uniform(0, 6, (n, 3)).astype(np.float32)], axis=1)

root = zarr.group(zarr.DirectoryStore(str(out / "pusht.zarr")))
data = root.create_group("data")
data.array("action", action, chunks=(64, 2))
data.array("state", state, chunks=(64, 5))
data.array("keypoint", rng.uniform(0, 512, (n, 9, 2)).astype(np.float32), chunks=(64, 9, 2))
data.array("img", rng.integers(0, 255, (n, 8, 8, 3), dtype=np.uint8), chunks=(16, 8, 8, 3))
root.create_group("meta").array("episode_ends", ends)

store = zarr.ZipStore(str(out / "umi.zarr.zip"), mode="w")
umi = zarr.group(store)
d = umi.create_group("data")
d.array("robot0_eef_pos", (action[:, :1] / 1000 * np.ones((n, 3))).astype(np.float32), chunks=(50, 3))
d.array("robot0_eef_rot_axis_angle", rng.normal(0, 0.01, (n, 3)).astype(np.float32), chunks=(50, 3))
d.array("robot0_gripper_width", np.linspace(0.02, 0.08, n, dtype=np.float32)[:, None], chunks=(50, 1))
umi.create_group("meta").array("episode_ends", ends)
store.close()

codecs = zarr.group(zarr.DirectoryStore(str(out / "codecs.zarr")))
for name, compressor in [
    ("blosc_zstd", numcodecs.Blosc(cname="zstd", clevel=3, shuffle=numcodecs.Blosc.SHUFFLE)),
    ("blosc_zlib", numcodecs.Blosc(cname="zlib", clevel=3, shuffle=numcodecs.Blosc.NOSHUFFLE)),
    ("blosc_lz4_noshuffle", numcodecs.Blosc(cname="lz4", clevel=5, shuffle=numcodecs.Blosc.NOSHUFFLE)),
    ("zlib", numcodecs.Zlib(level=1)),
    ("none", None),
]:
    codecs.array(name, state.astype(np.float64), chunks=(37, 5), compressor=compressor)
codecs.array("int16", (action * 10).astype(np.int16), chunks=(64, 2))

bad = zarr.group(zarr.DirectoryStore(str(out / "blosclz.zarr")))
bad.create_group("data").array("action", action, chunks=(64, 2), compressor=numcodecs.Blosc(cname="blosclz", shuffle=numcodecs.Blosc.BITSHUFFLE))
bad.create_group("meta").array("episode_ends", ends)

(out / "expected.json").write_text(json.dumps({"episode_ends": ends.tolist(), "state": state.astype(np.float64).tolist(), "int16": (action * 10).astype(np.int16).tolist()}))
print("wrote", sorted(p.name for p in out.iterdir()))
