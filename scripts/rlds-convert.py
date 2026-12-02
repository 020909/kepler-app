#!/usr/bin/env python3
"""
RLDS to LeRobot v3, which is the one rung of the intake ladder this build had never taken.

RLDS is what Open X-Embodiment and DROID publish: one tfrecord per shard, one episode per record, a
`steps` sequence inside it. LeRobot v3 is what Kepler reads natively, so the rung's whole job is to
write a table the application already opens rather than a fourth format it would need a reader for.

Three things are decided here and none of them is guessed at:

* **The clock is a hole, not a rate.** RLDS as DROID publishes it carries no timestamp per step, and a
  corpus with a fabricated timestamp is a corpus whose cadence check passes for the wrong reason. So
  `--fps` is declared, every stamp is `frame_index / fps`, and the dataset's `meta/info.json` carries a
  `kepler_intake` block naming the hole, in the same shape the ladder's own holes take.
* **The state is the joints plus the gripper**, which is the mapping `src/main/intake/droid.ts` already
  documents for DROID's schema: `observation.joint_position` with `observation.gripper_position`
  appended. A DROID schema without joint positions falls back to the cartesian pose and says so.
* **Camera bytes are written when this machine can encode them and named as a hole when it cannot.** A
  corpus that silently dropped three cameras reads exactly like one that never had them.

Runs on Kaggle rather than on the laptop because `tensorflow` has no macOS x86_64 wheel in the versions
this build can install, and because the shards are gigabytes.

Usage:
    python rlds-convert.py --input <dir with *.tfrecord*> --out <folder> --fps 15 [--limit 5]
"""
import argparse
import glob
import json
import os
import sys

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq

INFO = "meta/info.json"
TASKS = "meta/tasks.parquet"


def steps_of(episode):
    """The episode's steps, whether tfds handed back a tf.data.Dataset or a list of dicts."""
    steps = episode["steps"] if isinstance(episode, dict) else episode["steps"]
    if hasattr(steps, "as_numpy_iterator"):
        return list(steps.as_numpy_iterator())
    return list(steps)


def as_array(value):
    if isinstance(value, np.ndarray):
        return value.reshape(-1)
    if isinstance(value, (list, tuple)):
        return np.asarray(value, dtype=np.float64).reshape(-1)
    return np.asarray([value], dtype=np.float64)


def language_of(step):
    for key in ("language_instruction", "language_instruction_1", "natural_language_instruction"):
        value = step.get(key)
        if value is not None:
            text = value.decode("utf-8") if isinstance(value, bytes) else str(value)
            if text.strip():
                return text.strip()
    return ""


def observation_of(step):
    observation = step.get("observation", {}) or {}
    joints = observation.get("joint_position")
    gripper = observation.get("gripper_position")
    if joints is not None:
        state = as_array(joints)
        if gripper is not None:
            state = np.concatenate([state, as_array(gripper)])
        return state, "observation.joint_position + observation.gripper_position"
    cartesian = observation.get("cartesian_position")
    if cartesian is not None:
        state = as_array(cartesian)
        if gripper is not None:
            state = np.concatenate([state, as_array(gripper)])
        return state, "observation.cartesian_position + observation.gripper_position (no joint_position in this schema)"
    return None, ""


def cameras_of(step):
    """
    Camera keys and their pixels, for the video path; an empty dict when there are none.

    tfds hands an image feature back either as the encoded bytes the shard holds or as a decoded
    uint8 array, depending on the builder's decoders. Both are pixels and both are accepted; anything
    else in `observation` is a number and is not a camera.
    """
    observation = step.get("observation", {}) or {}
    cameras = {}
    for key, value in observation.items():
        if isinstance(value, bytes):
            if len(value) >= 4 and (value[:2] == b"\xff\xd8" or value[:8] == b"\x89PNG\r\n\x1a\n"):
                cameras[key] = value
            continue
        if isinstance(value, np.ndarray) and value.ndim == 3 and value.size > 0:
            cameras[key] = value
    return cameras


def read_tfds(path):
    """tfds is the connector the field uses; it reads the RLDS `Dataset` feature correctly for us."""
    import tensorflow_datasets as tfds

    builder = tfds.builder_from_directory(path)
    return builder.as_dataset(split="train")


def read_raw(paths):
    """A fallback: the RLDS `Dataset` feature is a `SequenceExample`, which TF can parse directly."""
    import tensorflow as tf

    def decode(record):
        context, sequence = tf.io.parse_single_sequence_example(
            record,
            context_features={"episode_metadata/file_path": tf.io.FixedLenFeature([], tf.string, default_value="")},
            sequence_features={
                "steps/action": tf.io.FixedLenSequenceFeature([], dtype=tf.string, allow_missing=True),
            },
        )
        return context, sequence

    dataset = tf.data.TFRecordDataset(paths)
    return [decode(record) for record in dataset]


def write_video(frames, destination, fps):
    """One mp4 per episode per camera. Returns False when this machine cannot encode, which is a hole."""
    try:
        import imageio.v2 as imageio
    except Exception:
        return False
    os.makedirs(os.path.dirname(destination), exist_ok=True)
    try:
        with imageio.get_writer(destination, fps=fps, codec="libx264", macro_block_size=1) as writer:
            for encoded in frames:
                writer.append_data(encoded if isinstance(encoded, np.ndarray) else imageio.imread(encoded))
    except Exception:
        if os.path.exists(destination):
            os.remove(destination)
        return False
    return True


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument(
        "--fps",
        type=float,
        default=None,
        help="the rate this corpus is declared to run at; required, because an RLDS shard as DROID publishes it carries no timestamp per step and a default here is a clock nobody chose",
    )
    parser.add_argument("--limit", type=int, default=0)
    parser.add_argument("--robot-type", default="droid")
    args = parser.parse_args()
    if args.fps is None or args.fps <= 0:
        raise SystemExit(
            "no --fps was declared and an RLDS shard carries no rate of its own: pass --fps <rate> so every timestamp is frame_index / fps, or the converted dataset would claim a clock nobody measured (RT-1, DROID and Open X-Embodiment do not agree on a default)"
        )

    shards = sorted(glob.glob(os.path.join(args.input, "*.tfrecord*")))
    if not shards:
        raise SystemExit(f"no tfrecord shards under {args.input}")

    episodes = read_tfds(args.input)
    holes = []
    states_by_frame = []
    actions_by_frame = []
    stamps = []
    episode_index = 0
    frames = 0
    tasks = []
    task_index = {}
    episode_rows = []
    camera_holes = set()
    camera_written = set()
    state_source = None

    for episode in episodes:
        steps = steps_of(episode)
        if len(steps) == 0:
            continue
        states = []
        actions = []
        for frame, step in enumerate(steps):
            state, source = observation_of(step)
            action = step.get("action")
            if state is None or action is None:
                holes.append({"name": f"episode {episode_index} frame {frame}", "sentence": "this step carries no observation state or no action, so the whole episode was skipped"})
                states = []
                break
            state_source = state_source or source
            states.append(state.astype(np.float32))
            actions.append(as_array(action).astype(np.float32))
            stamps.append(frame / args.fps)
            cameras = cameras_of(step)
            for key in cameras:
                if key not in camera_holes and key not in camera_written:
                    camera_holes.add(key)
        if len(states) == 0:
            episode_index += 1
            continue

        task = ""
        for step in steps:
            task = language_of(step)
            if task:
                break
        if task not in task_index:
            task_index[task] = len(tasks)
            tasks.append(task)

        start = frames
        for frame in range(len(states)):
            states_by_frame.append(states[frame])
            actions_by_frame.append(actions[frame])
            frames += 1
        episode_rows.append(
            {
                "episode_index": episode_index,
                "length": len(states),
                "task": task,
                "task_index": task_index[task],
                "dataset_from_index": start,
                # Exclusive, which is what the reader's own range check and tiling test assume.
                "dataset_to_index": start + len(states),
            }
        )

        for key in cameras_of(steps[0]):
            frames_for_camera = [cameras_of(step).get(key) for step in steps]
            if any(frame is None for frame in frames_for_camera):
                holes.append({"name": f"camera {key} of episode {episode_index}", "sentence": "this camera is missing on some steps of this episode, so the whole episode's video was not written"})
                continue
            # The folder is the feature name, because `video_path`'s `{video_key}` expands to that
            # and a file one directory above it is a camera the reader cannot find.
            destination = os.path.join(args.out, "videos", f"observation.images.{key}", "chunk-000", f"file-{episode_index:03d}.mp4")
            if write_video(frames_for_camera, destination, args.fps):
                camera_written.add(key)
            else:
                camera_holes.add(key)

        episode_index += 1
        if args.limit and episode_index >= args.limit:
            break

    for key in sorted(camera_holes - camera_written):
        holes.append(
            {
                "name": f"camera {key}",
                "sentence": "this build could not encode the camera's encoded frames into an mp4, so the corpus carries no pixels for it",
            }
        )

    if frames == 0:
        raise SystemExit("this shard produced no episode with both a state and an action")

    os.makedirs(os.path.join(args.out, "data", "chunk-000"), exist_ok=True)
    os.makedirs(os.path.join(args.out, "meta", "episodes", "chunk-000"), exist_ok=True)

    state_width = states_by_frame[0].shape[0]
    action_width = actions_by_frame[0].shape[0]
    features = {
        "observation.state": {"dtype": "float32", "shape": [state_width], "names": [f"joint_{index}" for index in range(state_width)]},
        "action": {"dtype": "float32", "shape": [action_width], "names": [f"action_{index}" for index in range(action_width)]},
        "timestamp": {"dtype": "float32", "shape": [1], "names": None},
        "frame_index": {"dtype": "int64", "shape": [1], "names": None},
        "episode_index": {"dtype": "int64", "shape": [1], "names": None},
        "index": {"dtype": "int64", "shape": [1], "names": None},
        "task_index": {"dtype": "int64", "shape": [1], "names": None},
    }
    video_keys = sorted(camera_written)
    for key in video_keys:
        features[f"observation.images.{key}"] = {"dtype": "video", "shape": [None, None, 3], "names": None, "info": {"video.fps": args.fps, "video.codec": "h264"}}

    state_matrix = np.stack(states_by_frame).astype(np.float32)
    action_matrix = np.stack(actions_by_frame).astype(np.float32)
    row_episode = np.zeros(frames, dtype=np.int64)
    row_frame = np.zeros(frames, dtype=np.int64)
    row_task = np.zeros(frames, dtype=np.int64)
    for row in episode_rows:
        row_episode[row["dataset_from_index"] : row["dataset_to_index"]] = row["episode_index"]
        row_frame[row["dataset_from_index"] : row["dataset_to_index"]] = np.arange(row["length"])
        row_task[row["dataset_from_index"] : row["dataset_to_index"]] = row["task_index"]

    table = pa.table(
        {
            "observation.state": pa.FixedSizeListArray.from_arrays(pa.array(state_matrix.reshape(-1), type=pa.float32()), state_width),
            "action": pa.FixedSizeListArray.from_arrays(pa.array(action_matrix.reshape(-1), type=pa.float32()), action_width),
            "timestamp": pa.array(np.asarray(stamps, dtype=np.float32)),
            "frame_index": pa.array(row_frame),
            "episode_index": pa.array(row_episode),
            "index": pa.array(np.arange(frames, dtype=np.int64)),
            "task_index": pa.array(row_task),
        }
    )
    pq.write_table(table, os.path.join(args.out, "data", "chunk-000", "file-000.parquet"))

    # `task_index` as well as the string: the reader keys the table on the index a data row carries.
    pq.write_table(
        pa.table({"task_index": pa.array(list(range(len(tasks)))), "task": pa.array(tasks)}),
        os.path.join(args.out, "meta", "tasks.parquet"),
    )

    episode_columns = {
        "episode_index": pa.array([row["episode_index"] for row in episode_rows]),
        "length": pa.array([row["length"] for row in episode_rows]),
        "tasks": pa.array([[row["task"]] for row in episode_rows]),
        "dataset_from_index": pa.array([row["dataset_from_index"] for row in episode_rows]),
        "dataset_to_index": pa.array([row["dataset_to_index"] for row in episode_rows]),
        "data/chunk_index": pa.array([0] * len(episode_rows)),
        "data/file_index": pa.array([0] * len(episode_rows)),
    }
    for key in video_keys:
        episode_columns[f"videos/observation.images.{key}/chunk_index"] = pa.array([0] * len(episode_rows))
        episode_columns[f"videos/observation.images.{key}/file_index"] = pa.array([row["episode_index"] for row in episode_rows])
        episode_columns[f"videos/observation.images.{key}/from_timestamp"] = pa.array(
            [row["dataset_from_index"] / args.fps for row in episode_rows], type=pa.float64()
        )
        episode_columns[f"videos/observation.images.{key}/to_timestamp"] = pa.array(
            [row["dataset_to_index"] / args.fps for row in episode_rows], type=pa.float64()
        )
    pq.write_table(pa.table(episode_columns), os.path.join(args.out, "meta", "episodes", "chunk-000", "file-000.parquet"))

    holes.append(
        {
            "name": "frame clock",
            "sentence": f"RLDS as published by DROID carries no timestamp per step, so every stamp is frame_index / {args.fps} and the rate is declared rather than measured",
        }
    )
    info = {
        "codebase_version": "v3.0",
        "robot_type": args.robot_type,
        "total_episodes": len(episode_rows),
        "total_frames": frames,
        "total_tasks": len(tasks),
        "total_videos": len(video_keys) * len(episode_rows),
        "total_chunks": 1,
        "chunks_size": 1000,
        "fps": args.fps,
        "splits": {"train": f"0:{len(episode_rows)}"},
        "data_path": "data/chunk-{chunk_index:03d}/file-{file_index:03d}.parquet",
        "video_path": "videos/{video_key}/chunk-{chunk_index:03d}/file-{file_index:03d}.mp4",
        "features": features,
        "kepler_intake": {
            "version": 1,
            "format": "rlds",
            "filesRead": shards,
            "fields": [
                {"field": "observation.state", "source": state_source or "unknown"},
                {"field": "action", "source": "action (float64, 7)"},
                {"field": "timestamp", "source": f"frame_index / {args.fps}"},
                {"field": "task_index", "source": "language_instruction"},
            ],
            "holes": holes,
        },
    }
    with open(os.path.join(args.out, INFO), "w", encoding="utf-8") as handle:
        json.dump(info, handle, indent=2)
        handle.write("\n")

    print(json.dumps({"episodes": len(episode_rows), "frames": frames, "tasks": len(tasks), "videos": video_keys, "holes": holes}, indent=2))


if __name__ == "__main__":
    main()
