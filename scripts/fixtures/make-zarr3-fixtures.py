"""Zarr format 3 fixtures, written with the real zarr-python 3 (its default format).

    python scripts/fixtures/make-zarr3-fixtures.py fixtures/zarr3      (zarr>=3)

pusht3.zarr   the Diffusion Policy layout (data/action, data/state, data/img, meta/episode_ends) with
              zarr 3's default codecs (bytes + zstd), plus data/state_blosc with Blosc lz4 shuffle
expected.json the values written
"""
import json
import shutil
import sys
from pathlib import Path

import numpy as np
import zarr
from zarr.codecs import BloscCodec, BloscShuffle

out = Path(sys.argv[1])
shutil.rmtree(out, ignore_errors=True)
out.mkdir(parents=True)
ends = np.array([25, 60], dtype=np.int64)
n = int(ends[-1])
t = np.arange(n, dtype=np.float32)
action = np.stack([np.sin(t / 5), np.cos(t / 7)], axis=1).astype(np.float32)
action[40:60] = action[40]
state = np.concatenate([action * 2, np.ones((n, 1), dtype=np.float32)], axis=1)
images = np.full((n, 12, 12, 3), 30, dtype=np.uint8)
for f in range(n):
    images[f, 0, : min(f, 12)] = 255

root = zarr.open_group(str(out / "pusht3.zarr"), mode="w", zarr_format=3)
data = root.create_group("data")
data.create_array("action", data=action, chunks=(16, 2))
data.create_array("state", data=state, chunks=(16, 3))
data.create_array("state_blosc", data=state.astype(np.float64), chunks=(16, 3), compressors=[BloscCodec(cname="lz4", clevel=5, shuffle=BloscShuffle.shuffle)])
data.create_array("img", data=images, chunks=(8, 12, 12, 3))
root.create_group("meta").create_array("episode_ends", data=ends)
(out / "expected.json").write_text(json.dumps({"state": state.astype(np.float64).tolist(), "ends": ends.tolist()}))
print(json.dumps(json.loads((out / "pusht3.zarr" / "data" / "state" / "zarr.json").read_text()), indent=1)[:900])
print(sorted(str(p.relative_to(out)) for p in (out / "pusht3.zarr" / "data" / "state").rglob("*"))[:6])
