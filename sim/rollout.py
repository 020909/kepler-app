#!/usr/bin/env python3
"""One rollout, one take, one line.

Kepler never imports torch and never grows a dependency on it. A rollout is a separate process
that steps an environment and prints one JSON line per thing that happened, so the application
reads an episode the same way whether it ran in this python or on a machine across the network.

The protocol, one object per line, on stdout:

    {"kind": "start", "env": ..., "episodes": ..., "seed": ..., "out": ...}
    {"kind": "take", "episode": 0, "success": true, "reward": 1.0, "ms": 214.0, "steps": 300,
     "take": "episode-0000.json"}
    {"kind": "done", "episodes": 10, "successes": 7, "wallMs": 2210.0}
    {"kind": "refused", "reason": "..."}      exit 2, nothing was run
    {"kind": "failed", "reason": "..."}       exit 1, something broke mid run

`take` is the object the application's own launcher reads, so a rollout and a fit look the same
to it. The take file beside it is the evidence: every state, every action, and the outcome.

A policy here is a hand written controller, not a model. The point of this step is that a person
can launch a run and get a finished episode back, with a success flag; a learned policy replaces
the controller without changing one line of the protocol.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import random
import sys
import time

ENV_ID = "gym_pusht/PushT-v0"

# PushT's action is **an absolute position in arena coordinates**, `Box(0, 512, (2,))`, not a
# normalised velocity: a controller that returns `[-1, 1]` drives the agent into the corner and
# the block never moves, which reads as a broken environment and is a broken action. The goal is
# the middle of the arena approximated by this controller, not the environment's own pose.
ARENA = 512.0
GOAL = (256.0, 256.0)
ORBIT = 170.0


def emit(kind: str, **fields: object) -> None:
    """One line, flushed at once: a reader that polls sees a take the moment it lands."""
    sys.stdout.write(json.dumps({"kind": kind, **fields}, default=float) + "\n")
    sys.stdout.flush()


def fail(kind: str, reason: str, code: int) -> "NoReturn":  # type: ignore[name-defined]
    emit(kind, reason=reason)
    raise SystemExit(code)


def scripted_action(observation: list[float]) -> list[float]:
    """Walk around the block, then push it at the goal.

    Crude on purpose. A controller that always succeeded would make a rollout's success flag
    useless as evidence, and the shape of this number is a property of the controller rather
    than of the machinery around it.

    The one thing that has to be right is the approach: a straight line to the far side of the
    block goes *through* the block, and a disc shoved from the wrong side takes the block away
    from the goal. So the controller orbits at arm's length until it is behind the block, and
    only then drives through it.
    """
    ax, ay, bx, by, _angle = observation
    to_goal = (GOAL[0] - bx, GOAL[1] - by)
    reach = max(1e-6, (to_goal[0] ** 2 + to_goal[1] ** 2) ** 0.5)
    push = (to_goal[0] / reach, to_goal[1] / reach)
    rel = (ax - bx, ay - by)
    arm = max(1e-6, (rel[0] ** 2 + rel[1] ** 2) ** 0.5)
    # How much of the agent's offset points the same way as "behind the block".
    behind_ness = (rel[0] * -push[0] + rel[1] * -push[1]) / arm
    # Close to the goal, stop orbiting and keep the block moving: a controller that circles
    # away at the last moment moves the block back out of the zone it almost reached.
    if behind_ness > 0.92 or reach < 90.0:
        # Press just past the block's far edge, which is where contact happens. Aiming a long
        # way past it sends the agent through and out the other side with the block untouched.
        target = (bx + push[0] * 45.0, by + push[1] * 45.0)
    else:
        want = math.atan2(-push[1], -push[0])
        have = math.atan2(rel[1], rel[0])
        turn = math.atan2(math.sin(want - have), math.cos(want - have))
        step = have + max(-0.6, min(0.6, turn))
        target = (bx + ORBIT * math.cos(step), by + ORBIT * math.sin(step))
    return [min(ARENA, max(0.0, target[0])), min(ARENA, max(0.0, target[1]))]


def policy_action(name: str, observation: list[float], rng: random.Random) -> list[float]:
    if name == "scripted":
        return scripted_action(observation)
    if name == "random":
        return [rng.uniform(0.0, ARENA), rng.uniform(0.0, ARENA)]
    return [0.0, 0.0]


def load_env():
    """The environment, or a refusal that says which install is missing rather than a traceback."""
    try:
        import gym_pusht  # noqa: F401
        import gymnasium
    except Exception as error:  # noqa: BLE001 - the message is the product
        fail(
            "refused",
            f"gym-pusht is not installed in {sys.executable}: {type(error).__name__}: {error}",
            2,
        )
    return gymnasium.make(ENV_ID, render_mode=None)


def run(args: argparse.Namespace) -> int:
    env = load_env()
    os.makedirs(args.out, exist_ok=True)
    rng = random.Random(args.seed)
    emit("start", env=ENV_ID, episodes=args.episodes, seed=args.seed, out=args.out, policy=args.policy)

    successes = 0
    started_all = time.perf_counter()
    for episode in range(args.episodes):
        started = time.perf_counter()
        observation, _info = env.reset(seed=args.seed + episode)
        states: list[list[float]] = []
        actions: list[list[float]] = []
        reward = 0.0
        success = False
        terminated = truncated = False
        steps = 0
        while not (terminated or truncated) and steps < args.max_steps:
            action = policy_action(args.policy, [float(value) for value in observation], rng)
            states.append([float(value) for value in observation])
            actions.append(action)
            observation, reward, terminated, truncated, info = env.step(action)
            steps += 1
            if bool(info.get("is_success", False)):
                success = True
        if success:
            successes += 1

        take = {
            "episode": episode,
            "seed": args.seed + episode,
            "env": ENV_ID,
            "policy": args.policy,
            "success": success,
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
            reward=float(reward),
            ms=round((time.perf_counter() - started) * 1000.0, 1),
            steps=steps,
            take=name,
        )

    emit(
        "done",
        episodes=args.episodes,
        successes=successes,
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
    parser.add_argument("--policy", choices=("scripted", "random", "zero"), default="scripted")
    return run(parser.parse_args(argv))


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
