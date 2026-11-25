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


def load_samples(takes: str) -> tuple[list[list[float]], list[list[float]]]:
    """Every (state, action) pair in the takes folder, in the order the episodes wrote them."""
    states: list[list[float]] = []
    actions: list[list[float]] = []
    for path in sorted(glob.glob(os.path.join(takes, "episode-*.json"))):
        with open(path, encoding="utf-8") as handle:
            take = json.load(handle)
        for state, action in zip(take.get("states", []), take.get("actions", [])):
            states.append([float(value) for value in state])
            actions.append([float(value) for value in action])
    return states, actions


def split(states: list[list[float]], actions: list[list[float]], share: float, seed: int):
    order = list(range(len(states)))
    random.Random(seed).shuffle(order)
    cut = max(1, int(len(order) * (1.0 - share)))
    train = order[:cut]
    val = order[cut:] or order[:1]
    return ([states[i] for i in train], [actions[i] for i in train], [states[i] for i in val], [actions[i] for i in val])


def fit_torch(xs, ys, xs_val, ys_val, epochs: int, hidden: int, lr: float):
    import torch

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
        loss = loss_fn(model(x), y)
        loss.backward()
        optimiser.step()
        model.eval()
        with torch.no_grad():
            val = float(loss_fn(model(xv), yv))
        history.append({"epoch": epoch, "loss": float(loss), "valLoss": val})
        emit("epoch", epoch=epoch, loss=round(float(loss), 6), valLoss=round(val, 6), ms=round((time.perf_counter() - started) * 1000, 1))

    # A torch Linear holds its matrix as [out, in]; the checkpoint's convention is [in, out], the
    # same one the numpy fitter writes and the runner multiplies by. Recording the tensor as it sits
    # produced a checkpoint the runner refused, which is how the first fit driven from the
    # application ended: shapes and numbers of the right size in the wrong order.
    weights = []
    shapes = []
    for parameter in model.parameters():
        tensor = parameter.detach().cpu()
        if tensor.dim() == 2:
            tensor = tensor.t()
        weights.append(tensor.reshape(-1).tolist())
        shapes.append(list(tensor.shape))
    return device, weights, shapes, history


def fit_numpy(xs, ys, xs_val, ys_val, epochs: int, hidden: int, lr: float):
    """A two layer net with plain SGD. The floor, so a laptop without torch can still fit."""
    import numpy as np

    x = np.asarray(xs, dtype=np.float64)
    y = np.asarray(ys, dtype=np.float64)
    xv = np.asarray(xs_val, dtype=np.float64)
    yv = np.asarray(ys_val, dtype=np.float64)
    rng = np.random.default_rng(7)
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

    weights = [w1.tolist(), b1.tolist(), w2.tolist(), b2.tolist()]
    shapes = [list(w1.shape), list(b1.shape), list(w2.shape), list(b2.shape)]
    return "cpu-numpy", weights, shapes, history


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description="Fit a small policy on the takes a rollout wrote.")
    parser.add_argument("--takes", default=".")
    parser.add_argument("--epochs", type=int, default=5)
    parser.add_argument("--hidden", type=int, default=64)
    parser.add_argument("--lr", type=float, default=0.001)
    parser.add_argument("--val-share", type=float, default=0.2)
    parser.add_argument("--seed", type=int, default=7)
    parser.add_argument("--out", default="checkpoint.json")
    args = parser.parse_args(argv)

    states, actions = load_samples(args.takes)
    if len(states) < 10:
        fail("refused", f"no takes to fit: {len(states)} (state, action) pairs in {args.takes}", 2)
    # Arena coordinates are 0 to 512 and actions are absolute positions in them, so a net trained
    # on the raw numbers diverges within three epochs: the gradient arrives enormous. Everything is
    # divided by SCALE and the checkpoint records the scale it used.
    xs, ys, xs_val, ys_val = split(states, actions, args.val_share, args.seed)

    SCALE = 256.0
    xs = [[value / SCALE for value in row] for row in xs]
    ys = [[value / SCALE for value in row] for row in ys]
    xs_val = [[value / SCALE for value in row] for row in xs_val]
    ys_val = [[value / SCALE for value in row] for row in ys_val]

    try:
        import torch  # noqa: F401

        backend = "torch"
    except Exception:  # noqa: BLE001 - the fallback is the point
        backend = "numpy"

    emit("start", takes=len(glob.glob(os.path.join(args.takes, "episode-*.json"))), samples=len(xs), backend=backend)
    if backend == "torch":
        device, weights, shapes, history = fit_torch(xs, ys, xs_val, ys_val, args.epochs, args.hidden, args.lr)
    else:
        device, weights, shapes, history = fit_numpy(xs, ys, xs_val, ys_val, args.epochs, args.hidden, args.lr)

    checkpoint = {
        "kind": "kepler-checkpoint",
        "backend": backend,
        "device": device,
        "hidden": args.hidden,
        "scale": SCALE,
        "lr": args.lr,
        "inputs": len(xs[0]),
        "outputs": len(ys[0]),
        "samples": len(xs),
        "validationSamples": len(xs_val),
        "shapes": shapes,
        "weights": weights,
        "history": history,
    }
    with open(args.out, "w", encoding="utf-8") as handle:
        json.dump(checkpoint, handle)
    params = sum(int(__import__("numpy").prod(shape)) for shape in shapes)
    emit("checkpoint", path=args.out, params=params, loss=round(history[-1]["loss"], 6))
    emit("done", epochs=args.epochs, loss=round(history[-1]["loss"], 6), backend=backend, device=device)
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
