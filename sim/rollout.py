#!/usr/bin/env python3
"""One rollout, one take, one line.

Kepler never imports torch and never grows a dependency on it. A rollout is a separate process
that steps an environment and prints one JSON line per thing that happened, so the application
reads an episode the same way whether it ran in this python or on a machine across the network.

The protocol, one object per line, on stdout:

    {"kind": "start", "env": ..., "episodes": ..., "seed": ..., "out": ..., "policy": ...}
    {"kind": "take", "episode": 0, "success": false, "coverage": 0.34, "reward": 0.36,
     "ms": 214.0, "steps": 300, "take": "episode-0000.json"}
    {"kind": "done", "episodes": 10, "successes": 0, "meanCoverage": 0.31, "wallMs": 2210.0}
    {"kind": "refused", "reason": "..."}      exit 2, nothing was run
    {"kind": "failed", "reason": "..."}       exit 1, something broke mid run

The policy here is a hand written controller, not a model, and it says so in the line it prints.
PushT's own success flag is a 95 percent coverage threshold; a controller of this shape has not
crossed it, so the number the loop compares is **mean coverage**, with the flag kept beside it as
the environment's fact rather than the product's pass mark. A number with a distribution beats a
pass mark, which is the argument for the station rather than a concession about the controller.

Two coverage numbers are recorded, not one. `coverage` is where the episode finished and
`bestCoverage` is the most of the goal it ever covered; the gap between them is whether the block
drifted back out or never arrived, and reporting only the peak would flatter every config that
pushes hard and loses the block afterwards.

The controller's constants come from a JSON config, out of `--config`, because a loop in which a
gain cannot be changed is a loop with nothing to iterate on.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import random
import sys
import time

import numpy as np

ENV_ID = "gym_pusht/PushT-v0"

ARENA = 512.0
# PushT's action is an absolute position in arena coordinates, `Box(0, 512, (2,))`, not a
# normalised velocity: a controller returning `[-1, 1]` drives the disc into a corner and the
# block never moves, which reads exactly like a broken environment.
GOAL = (256.0, 256.0)
GOAL_ANGLE = math.pi / 4

DEFAULTS = {
    # How far from the block's centre the disc aims. The T reaches 120 px along its stem and
    # 60 px along its bar, so this sits inside the stem's reach and beside the bar.
    "contact": 65.0,
    # Pixels of lateral offset per radian of angle error: pushing off centre is the only way a
    # disc can turn a T, because the disc carries no torque of its own.
    "torque_gain": 40.0,
    "torque_max": 50.0,
    # How far past the contact point the disc drives, which is what applies the push.
    "press": 25.0,
    # How aligned the disc must be before it presses instead of circling.
    "align": 0.8,
}


def emit(kind: str, **fields: object) -> None:
    """One line, flushed at once: a reader that polls sees a take the moment it lands."""
    sys.stdout.write(json.dumps({"kind": kind, **fields}, default=float) + "\n")
    sys.stdout.flush()


def fail(kind: str, reason: str, code: int):
    emit(kind, reason=reason)
    raise SystemExit(code)


def load_params(path: str | None) -> dict:
    """The run's composed config, or the defaults, with an unknown key refused by name."""
    params = dict(DEFAULTS)
    if path is None:
        return params
    with open(path, encoding="utf-8") as handle:
        given = json.load(handle)
    for key, value in given.items():
        if key not in DEFAULTS:
            raise SystemExit(f"sim/rollout.py: unknown expert parameter {key!r}; known: {sorted(DEFAULTS)}")
        if not isinstance(value, (int, float)):
            raise SystemExit(f"sim/rollout.py: expert parameter {key!r} must be a number")
        params[key] = float(value)
    return params


def wrap(angle: float) -> float:
    return math.atan2(math.sin(angle), math.cos(angle))


def expert_action(observation: list[float], params: dict) -> list[float]:
    """Get behind the block, off centre by a torque term, and push it at the goal.

    The lateral offset is the whole idea: a disc pushing through a body's centre can only
    translate it, so the offset is what turns a T toward the pose the goal region demands.
    """
    ax, ay, bx, by, angle = observation
    to_goal = (GOAL[0] - bx, GOAL[1] - by)
    reach = max(1e-6, math.hypot(*to_goal))
    forward = (to_goal[0] / reach, to_goal[1] / reach)
    error = wrap(GOAL_ANGLE - angle)
    lateral = max(-params["torque_max"], min(params["torque_max"], params["torque_gain"] * error))
    behind = (-forward[0] * params["contact"] + -forward[1] * lateral,
              -forward[1] * params["contact"] + forward[0] * lateral)
    span = max(1e-6, math.hypot(*behind))
    behind_unit = (behind[0] / span, behind[1] / span)
    rel = (ax - bx, ay - by)
    arm = max(1e-6, math.hypot(*rel))
    behind_ness = (rel[0] * behind_unit[0] + rel[1] * behind_unit[1]) / arm
    if behind_ness > params["align"]:
        target = (bx + behind_unit[0] * (params["contact"] - params["press"]),
                  by + behind_unit[1] * (params["contact"] - params["press"]))
    else:
        target = (bx + behind_unit[0] * (params["contact"] + 40.0),
                  by + behind_unit[1] * (params["contact"] + 40.0))
    return [min(ARENA, max(0.0, target[0])), min(ARENA, max(0.0, target[1]))]


class Checkpoint:
    """A trained policy, read the way its own checkpoint says it was written.

    The scale travels with the weights and is applied in exactly one place — here, on the way in
    and on the way out — because a policy fed unscaled observations produces plausible garbage with
    no error at all: the output is still a pair of numbers in the arena, and the run looks like a
    bad policy rather than a broken reader.
    """

    def __init__(self, path: str):
        with open(path, encoding="utf-8") as handle:
            record = json.load(handle)
        if record.get("kind") != "kepler-checkpoint":
            fail("refused", f"{path} is not a Kepler checkpoint: it says kind {record.get('kind')!r}", 2)
        shapes = record.get("shapes")
        weights = record.get("weights")
        if not isinstance(shapes, list) or not isinstance(weights, list) or len(shapes) != len(weights):
            fail("refused", f"{path} records {shapes!r} shapes and {weights!r} weight blocks, which cannot be paired", 2)
        self.scale = float(record.get("scale", 1.0))
        self.inputs = int(record.get("inputs", 0))
        self.outputs = int(record.get("outputs", 0))
        self.shapes = [[int(value) for value in shape] for shape in shapes]
        self.weights = [np.asarray(block, dtype=np.float64) for block in weights]
        for block, shape in zip(self.weights, self.shapes):
            # A block is written either as the matrix itself (the numpy fitter) or flattened with its
            # shape beside it (the torch fitter, which reshapes on the way out of its own tensors).
            # Both are the same weights, so the check is the count rather than the nesting: a block
            # whose size disagrees with its recorded shape is the lie worth refusing.
            if block.size != int(np.prod(shape)):
                fail("refused", f"{path} records shape {shape} for a block holding {block.size} numbers", 2)
        self.backend = record.get("backend")
        self.device = record.get("device")
        self.hidden = int(record.get("hidden", 0))

    def act(self, observation: list[float]) -> list[float]:
        if len(observation) != self.inputs:
            fail(
                "refused",
                f"the checkpoint was trained on {self.inputs} observations and this environment gives {len(observation)}",
                2,
            )
        x = np.asarray(observation, dtype=np.float64) / self.scale
        # Shapes are what give a flattened block its matrix back, so they are applied here once.
        blobs = [block.reshape(shape) for block, shape in zip(self.weights, self.shapes)]
        if len(blobs) == 4:
            w1, b1, w2, b2 = blobs
        else:
            w1, b1, w2, b2 = blobs[0], blobs[1], blobs[2], blobs[3]
        hidden = np.maximum(0.0, x @ w1 + b1)
        out = hidden @ w2 + b2
        return [float(min(ARENA, max(0.0, value * self.scale))) for value in out]


def policy_action(name: str, observation: list[float], rng: random.Random, params: dict, checkpoint: "Checkpoint | None" = None) -> list[float]:
    if name == "expert":
        return expert_action(observation, params)
    if name == "checkpoint":
        if checkpoint is None:
            fail("refused", "the checkpoint policy was asked for with no checkpoint file", 2)
        return checkpoint.act(observation)
    if name == "random":
        return [rng.uniform(0.0, ARENA), rng.uniform(0.0, ARENA)]
    return [0.0, 0.0]


def load_env():
    """The environment, or a refusal naming the install rather than a traceback."""
    try:
        import gym_pusht  # noqa: F401
        import gymnasium
    except Exception as error:  # noqa: BLE001 - the message is the product
        fail("refused", f"gym-pusht is not installed in {sys.executable}: {type(error).__name__}: {error}", 2)
    return gymnasium.make(ENV_ID, render_mode=None)


def run(args: argparse.Namespace) -> int:
    env = load_env()
    params = load_params(args.config)
    checkpoint = Checkpoint(args.checkpoint) if args.checkpoint is not None else None
    os.makedirs(args.out, exist_ok=True)
    rng = random.Random(args.seed)
    details: dict = {"env": ENV_ID, "episodes": args.episodes, "seed": args.seed, "out": args.out, "policy": args.policy, "params": params}
    if checkpoint is not None:
        details["checkpoint"] = {"backend": checkpoint.backend, "device": checkpoint.device, "scale": checkpoint.scale}
    emit("start", **details)

    successes = 0
    coverage_total = 0.0
    best_total = 0.0
    started_all = time.perf_counter()
    for episode in range(args.episodes):
        started = time.perf_counter()
        observation, _info = env.reset(seed=args.seed + episode)
        states: list[list[float]] = []
        actions: list[list[float]] = []
        reward = 0.0
        coverage = 0.0
        best_coverage = 0.0
        success = False
        terminated = truncated = False
        steps = 0
        while not (terminated or truncated) and steps < args.max_steps:
            action = policy_action(args.policy, [float(value) for value in observation], rng, params, checkpoint)
            states.append([float(value) for value in observation])
            actions.append(action)
            observation, reward, terminated, truncated, info = env.step(action)
            steps += 1
            coverage = float(info.get("coverage", coverage))
            best_coverage = max(best_coverage, coverage)
            if bool(info.get("is_success", False)):
                success = True
        if success:
            successes += 1
        coverage_total += coverage
        best_total += best_coverage

        take = {
            "episode": episode,
            "seed": args.seed + episode,
            "env": ENV_ID,
            "policy": args.policy,
            "params": params,
            "success": success,
            "coverage": coverage,
            "bestCoverage": best_coverage,
            "steps": steps,
            "reward": float(reward),
            "states": states,
            "actions": actions,
        }
        name = f"episode-{episode:04d}.json"
        path = os.path.join(args.out, name)
        # Written beside its own name and moved in, so a reader never sees half a take.
        with open(path + ".part", "w", encoding="utf-8") as handle:
            json.dump(take, handle)
        os.replace(path + ".part", path)

        emit(
            "take",
            episode=episode,
            success=success,
            coverage=round(coverage, 4),
            bestCoverage=round(best_coverage, 4),
            reward=float(reward),
            ms=round((time.perf_counter() - started) * 1000.0, 1),
            steps=steps,
            take=name,
        )

    emit(
        "done",
        episodes=args.episodes,
        successes=successes,
        meanCoverage=round(coverage_total / max(1, args.episodes), 4),
        meanBestCoverage=round(best_total / max(1, args.episodes), 4),
        wallMs=round((time.perf_counter() - started_all) * 1000.0, 1),
    )
    env.close()
    return 0


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description="Run episodes of a simulated environment and write one take each.")
    parser.add_argument("--episodes", type=int, default=1)
    parser.add_argument("--seed", type=int, default=1000)
    parser.add_argument("--out", default="takes")
    parser.add_argument("--max-steps", type=int, default=300)
    parser.add_argument("--policy", choices=("expert", "checkpoint", "random", "zero"), default="expert")
    parser.add_argument("--checkpoint", default=None, help="a checkpoint.json for the checkpoint policy")
    parser.add_argument("--config", default=None, help="JSON file of controller parameters")
    return run(parser.parse_args(argv))


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
