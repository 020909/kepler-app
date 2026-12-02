#!/usr/bin/env python3
"""One fit, one checkpoint, one line at a time.

This is the other half of the loop: a policy trained on takes the rollout wrote, on whatever
machine is doing the work. It keeps the same discipline as `rollout.py` — a separate process, JSON
lines on stdout, nothing of this in the application — because a fit and a rollout are two jobs with
one record.

    {"kind": "start", "takes": 8, "samples": 2400, "backend": "torch", "device": "cuda"}
    {"kind": "epoch", "epoch": 1, "loss": 0.0812, "valLoss": 0.0795, "ms": 412.0}
    {"kind": "checkpoint", "path": "checkpoint.json", "params": 1290, "loss": 0.0611}
    {"kind": "done", "epochs": 5, "loss": 0.0611, "backend": "torch"}

Torch is preferred and numpy is the floor: a Kaggle image has torch with a GPU behind it, this
laptop does not, and the same script has to run on both. The checkpoint is JSON either way, so the
file that comes back is readable by a reader that has no torch at all — which is this application.
"""
from __future__ import annotations

import argparse
import glob
import json
import math
import os
import random
import sys
import time


def emit(kind: str, **fields: object) -> None:
    sys.stdout.write(json.dumps({"kind": kind, **fields}, default=float) + "\n")
    sys.stdout.flush()


def fail(kind: str, reason: str, code: int):
    emit(kind, reason=reason)
    raise SystemExit(code)


def load_samples(takes: str, slice_ids: set[int] | None = None) -> tuple[list[list[float]], list[list[float]]]:
    """Every (state, action) pair in the takes folder, in the order the episodes wrote them.

    A slice narrows which episodes are read, by index, rather than copying them anywhere: the files
    stay where they are and the fit reads the ids the slice names. That is the whole point of a slice
    being a list, and a fit that recorded a slice it did not honour would be a result about a
    different dataset.
    """
    states: list[list[float]] = []
    actions: list[list[float]] = []
    for path in sorted(glob.glob(os.path.join(takes, "episode-*.json"))):
        with open(path, encoding="utf-8") as handle:
            take = json.load(handle)
        if slice_ids is not None and int(take.get("episode", -1)) not in slice_ids:
            continue
        for state, action in zip(take.get("states", []), take.get("actions", [])):
            states.append([float(value) for value in state])
            actions.append([float(value) for value in action])
    return states, actions


def load_dataset(root: str, slice_ids: set[int] | None = None) -> tuple[list[list[float]], list[list[float]], dict]:
    """Every (state, action) pair in a LeRobot v3 folder, with the provenance its metadata carries.

    The dataset a scene generates is a **LeRobot v3 folder**, not a folder of takes: `meta/info.json`
    describes it and the rows live in parquet chunks under `data/`. So this reads the chunks rather
    than inventing a second format, and it reads the `kepler` block of the metadata to know what it is
    fitting — a generated demonstration set, and which generator wrote it.

    pyarrow is preferred and pandas is the floor. Both ship in Kaggle's images; a machine with
    neither is refused by name rather than fitted on nothing.
    """
    info_path = os.path.join(root, "meta", "info.json")
    if not os.path.isfile(info_path):
        fail("refused", f"{root} is not a LeRobot dataset: it has no meta/info.json", 2)
    with open(info_path, encoding="utf-8") as handle:
        info = json.load(handle)
    chunks = sorted(glob.glob(os.path.join(root, "data", "**", "*.parquet"), recursive=True))
    if not chunks:
        fail("refused", f"{root} has no parquet chunk under data/, so there is nothing to fit", 2)

    states: list[list[float]] = []
    actions: list[list[float]] = []
    reader = None
    if _importable("pyarrow.parquet"):
        import pyarrow.parquet as reader  # type: ignore[no-redef]
    elif _importable("pandas"):
        import pandas as reader  # type: ignore[no-redef]
    else:
        fail("refused", "neither pyarrow nor pandas is installed, so a parquet dataset cannot be read", 2)

    rows: list[dict] = []
    for chunk in chunks:
        if hasattr(reader, "read_table"):
            table = reader.read_table(chunk)
            columns = {name: table.column(name).to_pylist() for name in table.column_names}
        else:
            frame = reader.read_parquet(chunk)
            columns = {name: frame[name].tolist() for name in frame.columns}
        for index in range(len(columns["observation.state"])):
            rows.append({name: columns[name][index] for name in columns})

    if slice_ids is not None:
        rows = [row for row in rows if int(row["episode_index"]) in slice_ids]

    # The scene every episode was drawn in, read from each episode's own first frame: the cup has
    # not moved yet at frame 0, the drawer's slide is constant for the whole episode, and the pose the
    # episode starts from is the one the arm holds before the plan begins.
    scene_of: dict[int, tuple[list[float], float, list[float]]] = {}
    for row in rows:
        episode = int(row["episode_index"])
        if episode in scene_of:
            continue
        scene_of[episode] = (
            [float(value) for value in row["observation.cup"]],
            _scalar(row["observation.drawer"]),
            [float(value) for value in row["observation.state"]][:5],
        )

    for row in rows:
        episode = int(row["episode_index"])
        cup_start, drawer, start = scene_of[episode]
        # The observation is the **scene** and the clock, and deliberately not the arm's own pose.
        #
        # That is a statement about the data rather than a shortcut. A demonstration written by a
        # scripted generator is an open-loop trajectory: `action` is the next pose the plan commands,
        # and nothing in it reacts to where the arm actually is. A net fitted on `(state, scene, t)`
        # learns to answer `pose_t + one step` from `pose_t`, and in a rollout its own lag is fed back
        # into it, so the arm follows the trajectory ten frames late and the place happens after the
        # episode has ended — measured, not feared: 0 of 40 held-out scenes, and the arm in the air at
        # the last frame. The maximum this data can teach is a scene-conditioned trajectory, so that is
        # what is fitted, and the result says so. A dataset with a corrective signal in it (a real
        # teleoperation set, or a generator that reacts to state) is what a feedback policy needs.
        states.append(start + cup_start + [drawer, float(row["timestamp"])])
        actions.append([float(value) for value in row["action"]])

    features = ["observation.start", "observation.cupStart", "observation.drawer", "timestamp"]
    kepler = info.get("kepler") or {}
    provenance = {
        "path": os.path.abspath(root),
        "kind": str(kepler.get("kind", "unknown")),
        "generator": kepler.get("generator"),
        "controller": kepler.get("controller"),
        "episodes": info.get("total_episodes"),
        "frames": info.get("total_frames"),
        "features": features,
        "fps": info.get("fps"),
        "chunks": len(chunks),
        "codebaseVersion": info.get("codebase_version"),
    }
    return states, actions, provenance


def _scalar(value: object) -> float:
    """A one-element column reads as a list in parquet and as a number in a take."""
    if isinstance(value, (list, tuple)):
        return float(value[0])
    return float(value)  # type: ignore[arg-type]


def _importable(name: str) -> bool:
    try:
        __import__(name)
        return True
    except Exception:  # noqa: BLE001 - a missing reader is a fact, not a failure to raise here
        return False


def _quantile(sorted_values: list[float], fraction: float) -> float:
    """Linear interpolation between the two nearest samples, which is what the reader matches."""
    if not sorted_values:
        return 0.0
    at = (len(sorted_values) - 1) * fraction
    low = int(math.floor(at))
    high = int(math.ceil(at))
    if low == high:
        return sorted_values[low]
    weight = at - low
    return sorted_values[low] * (1.0 - weight) + sorted_values[high] * weight


def feature_stats(rows: list[list[float]], width: int) -> list[dict]:
    """Mean, spread and the tails of every column, computed from the rows this fit reads.

    The statistics are per channel rather than per tensor because a normalisation is applied to a
    channel: one mean for eight joints is a normaliser that is wrong for seven of them. They are
    written beside the checkpoint as well as inside it, so a consumer that reads a folder rather
    than a file finds them where a LeRobot checkpoint puts its own.
    """
    columns: list[list[float]] = [[] for _ in range(width)]
    for row in rows:
        for index, value in enumerate(row[:width]):
            columns[index].append(float(value))
    stats = []
    for values in columns:
        count = len(values)
        mean = sum(values) / count if count else 0.0
        variance = sum((value - mean) ** 2 for value in values) / count if count else 0.0
        ordered = sorted(values)
        stats.append(
            {
                "mean": mean,
                "std": math.sqrt(variance),
                "min": ordered[0] if ordered else 0.0,
                "max": ordered[-1] if ordered else 0.0,
                "q01": _quantile(ordered, 0.01),
                "q99": _quantile(ordered, 0.99),
                "count": count,
            }
        )
    return stats


def _scale_of(states: list[list[float]], actions: list[list[float]]) -> float:
    """The largest magnitude in the data, rounded up to 1, 2 or 5 times a power of ten.

    A measured scale rather than a constant: the constant was the PushT arena's and it is only right
    for an environment whose numbers live in that arena.
    """
    largest = 0.0
    for row in states:
        for value in row:
            largest = max(largest, abs(float(value)))
    for row in actions:
        for value in row:
            largest = max(largest, abs(float(value)))
    if largest <= 0.0:
        return 1.0
    magnitude = 10 ** math.floor(math.log10(largest))
    for step in (1, 2, 5, 10):
        if largest <= step * magnitude:
            return float(step * magnitude)
    return float(10 * magnitude)


def split(states: list[list[float]], actions: list[list[float]], share: float, seed: int):
    order = list(range(len(states)))
    random.Random(seed).shuffle(order)
    cut = max(1, int(len(order) * (1.0 - share)))
    train = order[:cut]
    val = order[cut:] or order[:1]
    return ([states[i] for i in train], [actions[i] for i in train], [states[i] for i in val], [actions[i] for i in val])


def _torch_snapshot(model) -> tuple[list, list]:
    """The model's weights in the checkpoint's convention, which the flush and the end share."""
    weights: list = []
    shapes: list = []
    for parameter in model.parameters():
        tensor = parameter.detach().cpu()
        if tensor.dim() == 2:
            tensor = tensor.t()
        weights.append(tensor.reshape(-1).tolist())
        shapes.append(list(tensor.shape))
    return weights, shapes


def _session_guard(session: dict | None, flush, weights, shapes, history, epoch: int) -> bool:
    """Write a checkpoint when one is due, and say whether the session has run out.

    Two things a long fit needs and a short one does not notice: a checkpoint that is written while
    the fit is still going, so a session that dies at hour eleven has something from hour ten, and a
    stop before the service's own cap, so the fit ends by having saved rather than by being killed
    mid-write. The interval is the caller's; the arithmetic is here so the test and the loop agree.
    """
    if session is None:
        return False
    now = time.time()
    elapsed = now - float(session["startedAt"])
    if now - float(session["flushedAt"]) >= float(session["flushEverySeconds"]):
        flush(weights, shapes, history, epoch)
        session["flushedAt"] = now
        emit("checkpoint", epoch=epoch, partial=True, elapsedMinutes=round(elapsed / 60.0, 3))
    cap = session.get("capSeconds")
    if cap is not None and elapsed >= float(cap):
        emit("capped", epoch=epoch, elapsedMinutes=round(elapsed / 60.0, 3), capMinutes=round(float(cap) / 60.0, 3))
        session["cappedAt"] = epoch
        return True
    return False


def fit_torch(xs, ys, xs_val, ys_val, epochs: int, hidden: int, lr: float, scale: float, noise: float = 0.0, seed: int = 7, session: dict | None = None, flush=None):
    """A two-layer net, trained on the rows and on perturbed copies of them.

    The perturbation is the one thing here that is not plain behavioural cloning, and it exists
    because a clone of an open-loop trajectory is an **integrator**: the model is fitted to reproduce
    a pose from the pose it was given, so at rollout every little error is fed back in and the arm
    drifts a millimetre per frame until it is a cup's width away. Adding noise to the input during
    training teaches the same net to answer the *right* pose from a slightly wrong one, which is
    exactly what a closed-loop rollout asks it. The amount is recorded in the checkpoint.
    """
    import torch

    # The same seed is the same fit: the weights are a property of the data and the recipe, not of
    # the hour the run happened. Without this, two runs of one dataset landed at 99.0% and 93.0% on
    # the same held-out scenes, and a number that moves with the initialisation is a number the
    # product cannot restate.
    torch.manual_seed(seed)
    # The CPU seed is not the GPU seed. A CUDA run draws its initial weights and its input noise
    # from the device's own generator unless that generator is seeded too, and two runs of one
    # recipe then differ before the first epoch. cuDNN's autotuner can choose a different kernel per
    # run, so it is pinned as well; cuBLAS is told to reserve one workspace, which is the setting
    # its deterministic path requires. Some CUDA kernels are still not bitwise deterministic, which
    # is a property of the hardware rather than of this seed, and the checkpoint's digest is what
    # says whether two runs were the same.
    if torch.cuda.is_available():
        os.environ.setdefault("CUBLAS_WORKSPACE_CONFIG", ":4096:8")
        torch.cuda.manual_seed_all(seed)
        torch.backends.cudnn.deterministic = True
        torch.backends.cudnn.benchmark = False
        try:
            torch.use_deterministic_algorithms(True)
        except Exception:  # noqa: BLE001 - an older torch may not know an algorithm this build uses
            pass
    device = "cuda" if torch.cuda.is_available() else "cpu"
    x = torch.tensor(xs, dtype=torch.float32, device=device)
    y = torch.tensor(ys, dtype=torch.float32, device=device)
    xv = torch.tensor(xs_val, dtype=torch.float32, device=device)
    yv = torch.tensor(ys_val, dtype=torch.float32, device=device)
    model = torch.nn.Sequential(
        torch.nn.Linear(len(xs[0]), hidden), torch.nn.ReLU(), torch.nn.Linear(hidden, len(ys[0]))
    ).to(device)
    optimiser = torch.optim.Adam(model.parameters(), lr=lr)
    loss_fn = torch.nn.MSELoss()

    history = []
    for epoch in range(1, epochs + 1):
        started = time.perf_counter()
        model.train()
        optimiser.zero_grad()
        seen = x if noise <= 0.0 else x + (noise / scale) * torch.randn_like(x)
        loss = loss_fn(model(seen), y)
        loss.backward()
        optimiser.step()
        model.eval()
        with torch.no_grad():
            val = float(loss_fn(model(xv), yv))
        history.append({"epoch": epoch, "loss": float(loss), "valLoss": val})
        emit("epoch", epoch=epoch, loss=round(float(loss), 6), valLoss=round(val, 6), ms=round((time.perf_counter() - started) * 1000, 1))
        if session is not None and _session_guard(session, flush, *_torch_snapshot(model), history, epoch):
            break

    # A torch Linear holds its matrix as [out, in]; the checkpoint's convention is [in, out], the
    # same one the numpy fitter writes and the runner multiplies by. Recording the tensor as it sits
    # produced a checkpoint the runner refused, which is how the first fit driven from the
    # application ended: shapes and numbers of the right size in the wrong order.
    weights, shapes = _torch_snapshot(model)
    return device, weights, shapes, history


def _numpy_snapshot(w1, b1, w2, b2) -> tuple[list, list]:
    """The numpy fitter's blocks in the same flattened-with-shapes convention as the torch one."""
    return (
        [w1.reshape(-1).tolist(), b1.reshape(-1).tolist(), w2.reshape(-1).tolist(), b2.reshape(-1).tolist()],
        [list(w1.shape), list(b1.shape), list(w2.shape), list(b2.shape)],
    )


def fit_numpy(xs, ys, xs_val, ys_val, epochs: int, hidden: int, lr: float, seed: int = 7, session: dict | None = None, flush=None):
    """A two layer net with plain SGD. The floor, so a laptop without torch can still fit."""
    import numpy as np

    x = np.asarray(xs, dtype=np.float64)
    y = np.asarray(ys, dtype=np.float64)
    xv = np.asarray(xs_val, dtype=np.float64)
    yv = np.asarray(ys_val, dtype=np.float64)
    rng = np.random.default_rng(seed)
    w1 = rng.normal(scale=0.1, size=(x.shape[1], hidden))
    b1 = np.zeros(hidden)
    w2 = rng.normal(scale=0.1, size=(hidden, y.shape[1]))
    b2 = np.zeros(y.shape[1])

    history = []
    for epoch in range(1, epochs + 1):
        started = time.perf_counter()
        h = np.maximum(0.0, x @ w1 + b1)
        out = h @ w2 + b2
        error = out - y
        loss = float((error ** 2).mean())
        grad_out = 2.0 * error / error.size
        grad_w2 = h.T @ grad_out
        grad_b2 = grad_out.sum(axis=0)
        grad_h = (grad_out @ w2.T) * (h > 0)
        grad_w1 = x.T @ grad_h
        grad_b1 = grad_h.sum(axis=0)
        w2 -= lr * grad_w2
        b2 -= lr * grad_b2
        w1 -= lr * grad_w1
        b1 -= lr * grad_b1
        h_val = np.maximum(0.0, xv @ w1 + b1)
        val = float(((h_val @ w2 + b2 - yv) ** 2).mean())
        history.append({"epoch": epoch, "loss": loss, "valLoss": val})
        emit("epoch", epoch=epoch, loss=round(loss, 6), valLoss=round(val, 6), ms=round((time.perf_counter() - started) * 1000, 1))
        if session is not None:
            snapshot_weights, snapshot_shapes = _numpy_snapshot(w1, b1, w2, b2)
            if _session_guard(session, flush, snapshot_weights, snapshot_shapes, history, epoch):
                break

    # Flattened with the shape beside it, the same convention the torch fitter writes: a reader
    # that multiplies a block by a matrix cannot tell a nested list from a different matrix, and
    # one reader in this build refused the nested form by name.
    weights, shapes = _numpy_snapshot(w1, b1, w2, b2)
    return "cpu-numpy", weights, shapes, history


def _device_named(backend: str) -> str:
    """The device a running fit is on, which a mid-run checkpoint must state as plainly as the end."""
    if backend != "torch":
        return "cpu"
    try:
        import torch

        return "cuda" if torch.cuda.is_available() else "cpu"
    except Exception:  # noqa: BLE001 - a fit that wrote a checkpoint does not fail on describing it
        return "unknown"


def write_text(path: str, record: dict) -> None:
    """Write a JSON record whole, through a rename, so a reader never sees half a checkpoint."""
    temporary = f"{path}.tmp"
    with open(temporary, "w", encoding="utf-8") as handle:
        json.dump(record, handle)
    os.replace(temporary, path)


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description="Fit a small policy on the takes a rollout wrote, or on a LeRobot dataset.")
    parser.add_argument("--takes", default=None, help="a folder of episode-N.json takes, as a rollout writes them")
    parser.add_argument("--dataset", default=None, help="a LeRobot v3 dataset folder, as the scene generator writes it")
    parser.add_argument("--epochs", type=int, default=5)
    parser.add_argument("--hidden", type=int, default=64)
    parser.add_argument("--lr", type=float, default=0.001)
    parser.add_argument("--val-share", type=float, default=0.2)
    parser.add_argument("--seed", type=int, default=7)
    parser.add_argument("--out", default="checkpoint.json")
    parser.add_argument(
        "--input-noise",
        type=float,
        default=0.02,
        help="radians of input perturbation during training, which is what stops a clone of an open-loop trajectory from integrating its own error",
    )
    parser.add_argument("--run-record", default=None, help="where to write what this fit read and where it ran")
    parser.add_argument(
        "--dataset-id",
        default=None,
        help="the identity of the dataset this fit reads, so the record names the object rather than the folder",
    )
    parser.add_argument(
        "--slice-ids",
        default=None,
        help="a comma separated list of episode ids: the slice this fit reads, by id, with nothing copied",
    )
    parser.add_argument(
        "--split-hash",
        default=None,
        help="the hash of the train/validation/test declaration this fit was launched under",
    )
    parser.add_argument(
        "--code-revision",
        default=None,
        help="the digest of the code this job was pushed with, carried into the record so a result names the revision that produced it",
    )
    parser.add_argument(
        "--session-cap-minutes",
        type=float,
        default=720.0,
        help="the service's session cap: the fit saves and stops before it, so a kill never interrupts a write (Kaggle's is 12 hours)",
    )
    parser.add_argument(
        "--checkpoint-every-minutes",
        type=float,
        default=30.0,
        help="how often a checkpoint is written while the fit is still going",
    )
    args = parser.parse_args(argv)

    started = time.time()
    slice_ids = None
    if args.slice_ids is not None and args.slice_ids.strip() != "":
        try:
            slice_ids = {int(value) for value in args.slice_ids.split(",") if value.strip() != ""}
        except ValueError:
            fail("refused", f"--slice-ids {args.slice_ids} is not a list of episode ids", 2)
    provenance = {"datasetId": args.dataset_id, "sliceIds": sorted(slice_ids) if slice_ids is not None else None, "splitHash": args.split_hash}
    if args.dataset is not None:
        states, actions, source = load_dataset(args.dataset, slice_ids)
        takes = None
    else:
        takes = args.takes if args.takes is not None else "."
        states, actions = load_samples(takes, slice_ids)
        read = len(glob.glob(os.path.join(takes, "episode-*.json"))) if slice_ids is None else len(slice_ids)
        source = {"path": os.path.abspath(takes), "kind": "takes", "episodes": read}
    source = {**source, **provenance}
    # The names, in order, of what one observation row is. A checkpoint that names its inputs can be
    # driven by a reader that never saw this trainer; a checkpoint that only records a width cannot.
    observation = source.get("features") or ["observation.state"]
    if len(states) < 10:
        fail("refused", f"no takes to fit: {len(states)} (state, action) pairs in {args.dataset or takes}", 2)
    # The numbers are divided by a scale the checkpoint records, because a net trained on the raw
    # values diverges: PushT's actions are absolute positions in a 512-pixel arena, and a joint
    # trajectory is in radians. The scale used to be the arena's constant, which is right for exactly
    # one environment and wrong for every other: on radians it divides 1.7 by 256, so the layer's
    # input is noise and the fit learns a constant that is 2.3 rad off. So the scale is **measured**
    # from the data it is about to divide, rounded up to a round number, and written beside the
    # weights.
    xs, ys, xs_val, ys_val = split(states, actions, args.val_share, args.seed)

    SCALE = _scale_of(states, actions)
    xs = [[value / SCALE for value in row] for row in xs]
    ys = [[value / SCALE for value in row] for row in ys]
    xs_val = [[value / SCALE for value in row] for row in xs_val]
    ys_val = [[value / SCALE for value in row] for row in ys_val]

    try:
        import torch  # noqa: F401

        backend = "torch"
    except Exception:  # noqa: BLE001 - the fallback is the point
        backend = "numpy"

    """
    The per-channel statistics, computed from the rows before anything is fitted.

    They are what a consumer applies to its own observations, so they are measured from the data this
    fit reads rather than from the service's other datasets. A fit that wrote only its scale forced
    every reader to guess the rest, and one reader guessed wrong.
    """
    normalization = {
        "kind": "kepler-norm-stats",
        "version": 1,
        "observation": feature_stats(states, len(states[0])),
        "action": feature_stats(actions, len(actions[0])),
        "observationNames": list(observation),
        "source": source,
        "codeRevision": args.code_revision,
    }

    session = {
        "startedAt": started,
        "flushedAt": started,
        "flushEverySeconds": max(1.0, args.checkpoint_every_minutes * 60.0),
        "capSeconds": None if args.session_cap_minutes <= 0 else args.session_cap_minutes * 60.0,
    }

    def flush(weights_now, shapes_now, history_now, epoch_now: int) -> None:
        """A checkpoint while the fit is still going, with the same shape as the final one."""
        partial = {
            "kind": "kepler-checkpoint",
            "backend": backend,
            "device": _device_named(backend),
            "hidden": args.hidden,
            "scale": SCALE,
            "lr": args.lr,
            "inputNoise": args.input_noise,
            "observation": observation,
            "inputs": len(xs[0]),
            "outputs": len(ys[0]),
            "samples": len(xs),
            "samplesInCheckpoint": len(xs),
            "validationSamples": len(xs_val),
            "shapes": shapes_now,
            "weights": weights_now,
            "history": history_now,
            "source": source,
            "normalization": normalization,
            "codeRevision": args.code_revision,
            "epoch": epoch_now,
            "epochs": args.epochs,
            "partial": True,
        }
        write_text(args.out, partial)

    emit("start", source=source, samples=len(xs), backend=backend, epochs=args.epochs)
    if backend == "torch":
        device, weights, shapes, history = fit_torch(xs, ys, xs_val, ys_val, args.epochs, args.hidden, args.lr, SCALE, args.input_noise, args.seed, session, flush)
    else:
        device, weights, shapes, history = fit_numpy(xs, ys, xs_val, ys_val, args.epochs, args.hidden, args.lr, args.seed, session, flush)

    """
    The card, named rather than assumed, because a result that does not say what it trained on is a
    result a reader has to guess the cost of. `torch.cuda.get_device_name` is the service's own answer
    about the hardware, and `cpu-numpy` is this build's honest floor.
    """
    card = None
    torch_version = None
    if backend == "torch":
        import torch

        torch_version = torch.__version__
        card = torch.cuda.get_device_name(0) if device == "cuda" else None
    checkpoint = {
        "kind": "kepler-checkpoint",
        "backend": backend,
        "device": device,
        "card": card,
        "torch": torch_version,
        "hidden": args.hidden,
        "scale": SCALE,
        "lr": args.lr,
        "inputNoise": args.input_noise,
        "observation": observation,
        "inputs": len(xs[0]),
        "outputs": len(ys[0]),
        "samples": len(xs),
        "validationSamples": len(xs_val),
        "shapes": shapes,
        "weights": weights,
        "history": history,
        "source": source,
        "normalization": normalization,
        "codeRevision": args.code_revision,
        "epochs": args.epochs,
        "epoch": history[-1]["epoch"],
        "cappedAt": session.get("cappedAt"),
    }
    write_text(args.out, checkpoint)
    """
    The statistics beside the checkpoint, in the layout a consumer of a folder looks for.

    They are also inside the checkpoint, because a weights file that arrives without its sibling is
    still a policy nobody can normalise. Two copies of one object, not two objects: this file is
    written from the same variable the checkpoint carries.
    """
    normalization_path = os.path.join(os.path.dirname(os.path.abspath(args.out)), "norm_stats.json")
    write_text(normalization_path, normalization)
    params = sum(int(math.prod(shape)) for shape in shapes)
    emit("checkpoint", path=args.out, params=params, loss=round(history[-1]["loss"], 6), normStats=os.path.basename(normalization_path))
    emit("done", epochs=args.epochs, ranEpochs=len(history), loss=round(history[-1]["loss"], 6), backend=backend, device=device, card=card, cappedAt=session.get("cappedAt"))
    if args.run_record is not None:
        record = {
            "kind": "kepler-run",
            "backend": backend,
            "device": device,
            "card": card,
            "torch": torch_version,
            "epochs": args.epochs,
            "hidden": args.hidden,
            "samples": len(xs),
            "validationSamples": len(xs_val),
            "source": source,
            "normalization": normalization_path,
            "codeRevision": args.code_revision,
            "ranEpochs": len(history),
            "cappedAt": session.get("cappedAt"),
            "sessionCapMinutes": args.session_cap_minutes,
            "checkpointEveryMinutes": args.checkpoint_every_minutes,
            "firstLoss": round(history[0]["loss"], 6),
            "lastLoss": round(history[-1]["loss"], 6),
            "wallMs": round((time.time() - started) * 1000),
        }
        with open(args.run_record, "w", encoding="utf-8") as handle:
            json.dump(record, handle, indent=2)
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
