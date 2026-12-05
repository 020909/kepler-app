"""A LeRobot v2.1 dataset in the layout LeRobot 0.1-0.3 wrote (and most of the Hub still holds):
meta/info.json (codebase_version v2.1), meta/episodes.jsonl, meta/tasks.jsonl, one parquet per
episode under data/chunk-000/, observation.state and action as list<float32>. Written with pyarrow.

    python scripts/fixtures/make-lerobot-v21-fixture.py fixtures/lerobot-v21
Episode 2 holds still for its last half, so the ranking has something to find. Each episode has an
observation.images.front video, an ffmpeg test pattern (H.264, 96x72) as long as the episode.
"""
import json
import subprocess
import math
import shutil
import sys
from pathlib import Path

import pyarrow as pa
import pyarrow.parquet as pq

out = Path(sys.argv[1])
shutil.rmtree(out, ignore_errors=True)
(out / "meta").mkdir(parents=True)
(out / "data" / "chunk-000").mkdir(parents=True)
lengths = [40, 50, 60]
fps = 30
info = {
    "codebase_version": "v2.1",
    "robot_type": "so100",
    "total_episodes": len(lengths),
    "total_frames": sum(lengths),
    "total_tasks": 1,
    "total_videos": len(lengths),
    "total_chunks": 1,
    "chunks_size": 1000,
    "fps": fps,
    "splits": {"train": f"0:{len(lengths)}"},
    "data_path": "data/chunk-{episode_chunk:03d}/episode_{episode_index:06d}.parquet",
    "video_path": "videos/chunk-{episode_chunk:03d}/{video_key}/episode_{episode_index:06d}.mp4",
    "features": {
        "action": {"dtype": "float32", "shape": [6], "names": ["a0", "a1", "a2", "a3", "a4", "a5"]},
        "observation.images.front": {"dtype": "video", "shape": [72, 96, 3], "names": ["height", "width", "channel"]},
        "observation.state": {"dtype": "float32", "shape": [6], "names": ["s0", "s1", "s2", "s3", "s4", "s5"]},
        "timestamp": {"dtype": "float32", "shape": [1], "names": None},
        "frame_index": {"dtype": "int64", "shape": [1], "names": None},
        "episode_index": {"dtype": "int64", "shape": [1], "names": None},
        "index": {"dtype": "int64", "shape": [1], "names": None},
        "task_index": {"dtype": "int64", "shape": [1], "names": None},
    },
}
(out / "meta" / "info.json").write_text(json.dumps(info, indent=2))
(out / "meta" / "tasks.jsonl").write_text(json.dumps({"task_index": 0, "task": "Pick the cube and place it in the bin."}) + "\n")
episodes = []
index = 0
for e, length in enumerate(lengths):
    states, actions = [], []
    for i in range(length):
        progress = i / length if not (e == 2 and i > length // 2) else 0.5
        state = [math.sin(progress * 3 + j) for j in range(6)]
        states.append(state)
        actions.append([value + 0.01 for value in state])
    table = pa.table({
        "action": pa.array(actions, type=pa.list_(pa.float32())),
        "observation.state": pa.array(states, type=pa.list_(pa.float32())),
        "timestamp": pa.array([i / fps for i in range(length)], type=pa.float32()),
        "frame_index": pa.array(list(range(length)), type=pa.int64()),
        "episode_index": pa.array([e] * length, type=pa.int64()),
        "index": pa.array(list(range(index, index + length)), type=pa.int64()),
        "task_index": pa.array([0] * length, type=pa.int64()),
    })
    pq.write_table(table, out / "data" / "chunk-000" / f"episode_{e:06d}.parquet")
    video = out / "videos" / "chunk-000" / "observation.images.front" / f"episode_{e:06d}.mp4"
    video.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", f"testsrc=size=96x72:rate={fps}", "-t", f"{length / fps:.4f}", "-pix_fmt", "yuv420p", "-c:v", "libx264", "-map_metadata", "-1", "-fflags", "+bitexact", str(video)], check=True)
    episodes.append({"episode_index": e, "tasks": ["Pick the cube and place it in the bin."], "length": length})
    index += length
(out / "meta" / "episodes.jsonl").write_text("".join(json.dumps(one) + "\n" for one in episodes))
print("wrote", out)
