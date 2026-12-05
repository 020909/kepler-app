"""Simulator faults on PushT, logged while LeRobot runs the episode (K31 Task 1.6).

`install(audit_dir)` wraps gym-pusht's `PushTEnv.reset` and `step` so every episode writes one
JSON line per event to `<audit_dir>/pusht-<seed>.jsonl`:

  {"t": "reset", "seed": s, "agent": [x, y], "block": [x, y, angle], "gap": d}
  {"t": "step", "i": n, "agent": [...], "block": [...], "gap": d, "moved": m, "contact": c}

`gap` is the distance from the agent's centre to the T's surface (negative inside it); the agent is
a disc of radius 15, so a gap under 15 at reset means the two were spawned overlapping and the
solver will push them apart on the first step. `moved` is how far the T travelled in that step and
`contact` whether the agent was touching it at either end of the step. Kepler reads these logs and
flags episodes where the simulator, not the policy, moved the block:

  spawn-overlap  the agent started inside the T (measured on this Mac: 27 of 300 seeds, 9%)
  teleport       the T moved more than 20 px in one step with no agent contact

Nothing here changes what the policy sees or does; it only reads the simulator's state.
"""

import json
import os
import pathlib

AGENT_RADIUS = 15.0


def _gap(env):
    position = env.agent.position
    return float(min(shape.point_query(position).distance for shape in env.block.shapes))


def _pose(body):
    return [float(body.position[0]), float(body.position[1])] + ([float(body.angle)] if hasattr(body, "angle") else [])


def install(audit_dir, env_class=None):
    if env_class is None:
        from gym_pusht.envs.pusht import PushTEnv as env_class  # noqa: N813
    folder = pathlib.Path(audit_dir)
    folder.mkdir(parents=True, exist_ok=True)
    # Installed once per process: the driver and sitecustomize may both ask in the same interpreter.
    if getattr(env_class, "_kepler_audited", False):
        return
    env_class._kepler_audited = True
    original_reset = env_class.reset
    original_step = env_class.step

    def write(env, record):
        handle = getattr(env, "_kepler_audit", None)
        if handle is not None:
            handle.write(json.dumps(record) + "\n")
            handle.flush()

    def reset(self, seed=None, options=None):
        answer = original_reset(self, seed=seed, options=options)
        handle = getattr(self, "_kepler_audit", None)
        if handle is not None:
            handle.close()
        name = f"pusht-{seed}.jsonl" if seed is not None else f"pusht-unseeded-{id(self)}.jsonl"
        self._kepler_audit = open(folder / name, "w")
        self._kepler_step = 0
        write(self, {"t": "reset", "seed": seed, "agent": _pose(self.agent)[:2], "block": _pose(self.block), "gap": _gap(self)})
        return answer

    def step(self, action):
        before = _pose(self.block)
        touching_before = _gap(self) <= AGENT_RADIUS + 2.0
        answer = original_step(self, action)
        after = _pose(self.block)
        gap = _gap(self)
        moved = ((after[0] - before[0]) ** 2 + (after[1] - before[1]) ** 2) ** 0.5
        self._kepler_step = getattr(self, "_kepler_step", 0) + 1
        write(
            self,
            {
                "t": "step",
                "i": self._kepler_step,
                "agent": _pose(self.agent)[:2],
                "block": after,
                "gap": gap,
                "moved": moved,
                "contact": touching_before or gap <= AGENT_RADIUS + 2.0,
            },
        )
        return answer

    env_class.reset = reset
    env_class.step = step


if __name__ == "__main__" and os.environ.get("KEPLER_AUDIT_DIR"):
    install(os.environ["KEPLER_AUDIT_DIR"])
