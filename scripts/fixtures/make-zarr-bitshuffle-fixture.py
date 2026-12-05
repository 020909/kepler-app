"""Beta hardening: Blosc bit shuffle, as Diffusion Policy's own pusht_cchi_v7_replay.zarr is written.

    python scripts/fixtures/make-zarr-bitshuffle-fixture.py fixtures/zarr-bitshuffle   (zarr<3, numcodecs)

The real PushT replay buffer refused to open in Kepler (measured 5 Dec 2026): its arrays are Blosc
lz4 with BITSHUFFLE. This writes the same layout small, with chunk lengths that are and are not a
multiple of eight elements (Blosc bit-shuffles whole groups of eight and copies the rest), float32,
float64 and uint8, and the values Kepler must read back.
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
rng = np.random.default_rng(11)
ends = np.array([30, 77], dtype=np.int64)
n = int(ends[-1])
bit = numcodecs.Blosc(cname="lz4", clevel=5, shuffle=numcodecs.Blosc.BITSHUFFLE)

t = np.arange(n, dtype=np.float32)
action = np.stack([200 + 80 * np.sin(t / 7), 250 + 60 * np.cos(t / 9)], axis=1).astype(np.float32)
state = np.concatenate([action + rng.normal(0, 1, action.shape).astype(np.float32), rng.uniform(0, 6, (n, 3)).astype(np.float32)], axis=1)
img = rng.integers(0, 255, (n, 8, 8, 3), dtype=np.uint8)

root = zarr.group(zarr.DirectoryStore(str(out / "pusht.zarr")))
data = root.create_group("data")
data.array("action", action, chunks=(64, 2), compressor=bit)          # 128 elements: whole groups of eight
data.array("state", state, chunks=(37, 5), compressor=bit)            # 185 elements: a leftover of one
data.array("img", img, chunks=(5, 8, 8, 3), compressor=bit)          # uint8, bit planes of one byte
data.array("wide", state.astype(np.float64), chunks=(13, 5), compressor=bit)  # 65 elements, typesize 8
root.create_group("meta").array("episode_ends", ends)

(out / "expected.json").write_text(json.dumps({
    "episode_ends": ends.tolist(),
    "action": action.astype(np.float64).tolist(),
    "state": state.astype(np.float64).tolist(),
    "img_first": img[0].reshape(-1).tolist(),
    "img_last": img[-1].reshape(-1).tolist(),
}))
print("wrote", sorted(p.name for p in out.iterdir()), "numcodecs", numcodecs.__version__, "zarr", zarr.__version__)
