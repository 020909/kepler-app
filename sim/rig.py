#!/usr/bin/env python3
"""The simulated rig: one process that owns a control loop, a camera and a joint state.

This is the simulator's implementation of the rig interface, and it is the first one. A real arm
plugs in behind the same six calls — connect, state, act, reset, capture, capabilities — and the
application is written against those, not against this file. Everything the application can learn
about a rig comes back through the lines below.

The protocol, one JSON object per line, commands on stdin and answers on stdout:

    {"id": 1, "op": "connect"}                     -> {"id": 1, "kind": "connected", ...}
    {"id": 2, "op": "capabilities"}                -> {"id": 2, "kind": "capabilities", ...}
    {"id": 3, "op": "record"}                      -> {"id": 3, "kind": "record", "device": {...}}
    {"id": 4, "op": "state"}                       -> {"id": 4, "kind": "state", ...}
    {"id": 5, "op": "act", "action": [x, y]}       -> {"id": 5, "kind": "acted", "accepted": true}
    {"id": 6, "op": "reset", "pose": [x, y]}       -> {"id": 6, "kind": "reset", ...}
    {"id": 7, "op": "capture", "dir": "...", "frames": 20}
                                                   -> {"id": 7, "kind": "captured", ...}
    {"id": 8, "op": "close"}                       -> exits 0

A command that cannot be honoured answers `{"id": n, "kind": "refused", "reason": "..."}`, and
nothing is guessed: a rig that cannot say what it is says so.

**What this rig is not.** There is no arm. There is one 2 degree of freedom effector in a flat
arena, so `gripper` is null rather than a number, the firmware list is empty, and the serials name
the process rather than a device. Every one of those absences is a sentence in the record the
application prints, which is why the surface says `simulated` wherever it draws one.

**Frames are real frames.** The camera renders the environment the control loop is stepping, at
its own rate, into a ring of PNG files, and counts what it produced and what it dropped. That is
what makes the capture strip and the pre-release gate measurable against something a person can
see rather than a number the application invents.

The camera decimates by two, so the recorded frame is 340 by 340 from the environment's 680 by
680 render. The record states the size it actually records, and the intrinsics are that mapping's
own: the arena is 512 units across and the render is 680 pixels across, so a pixel is 512/680
arena units and the focal length below is the reciprocal of that at the recorded size.
"""
from __future__ import annotations

import json
import math
import os
import platform
import queue
import struct
import sys
import threading
import time
import zlib

import numpy as np

ENV_ID = "gym_pusht/PushT-v0"
ARENA = 512.0
RENDER_PX = 680
DECIMATE = 2
CAMERA_ID = "overhead"
CAMERA_FPS = 10.0
LOOP_HZ = 20.0
# How many fresh resets a start distribution is measured over, and the first seed it uses.
START_SAMPLES = 24
START_SEED = 90_000
RING = 12
TAIL_SAMPLES = 512
# How far a reset step may move the effector, in arena units, per loop period. Twenty hertz over a
# four hundred unit return is a twenty step move at this clip, which is slow enough to watch.
RESET_CLIP = 20.0

# The arena is 512 units across and the environment renders 680 pixels across; the recorded frame
# is that render decimated by two. One pixel is therefore 512/680 arena units and the focal length
# is its reciprocal, which is a measurement of this camera rather than a plausible number.
PX_PER_UNIT = (RENDER_PX / DECIMATE) / ARENA
FOCAL_PX = round(1.0 / PX_PER_UNIT, 4)
WIDTH = RENDER_PX // DECIMATE
HEIGHT = RENDER_PX // DECIMATE


def emit(obj: dict) -> None:
    sys.stdout.write(json.dumps(obj, default=float) + "\n")
    sys.stdout.flush()


def png_bytes(rgb: np.ndarray) -> bytes:
    """A PNG of an RGB array, with zlib and struct from the standard library and nothing else.

    The alternative is a pillow dependency for one encode, and this build's rule is that a rig
    process ships with what a python already has.
    """
    height, width, _channels = rgb.shape
    raw = b"".join(b"\x00" + rgb[row].tobytes() for row in range(height))

    def chunk(tag: bytes, payload: bytes) -> bytes:
        return (
            struct.pack(">I", len(payload))
            + tag
            + payload
            + struct.pack(">I", zlib.crc32(tag + payload) & 0xFFFFFFFF)
        )

    header = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(raw, 6))
        + chunk(b"IEND", b"")
    )


class Rig:
    """The control loop, the camera and the state, all on one thread.

    One thread owns the environment because an environment stepped from two threads is a race with
    a step counter in it, and the numbers that come out of such a loop look like a training problem
    rather than a concurrency one.
    """

    def __init__(self, config_path: str | None):
        self.params = load_params(config_path)
        self.env = make_env()
        self.lock = threading.Lock()
        self.commands: "queue.Queue[dict]" = queue.Queue()
        self.pending_action = None
        self.pending_reset = None
        self.episode = 0
        self.observation = None
        self.coverage = 0.0
        self.succeeded = False
        # A reset in flight: the pose it is returning to and how far through it is. The plan is
        # advanced one step per loop period rather than in one go, because a reset that blocks the
        # loop makes a slow reset and a hung reset look identical on the loop rate cell.
        self.reset_plan = None
        self.frame = None
        self.frame_index = 0
        self.frames_produced = 0
        self.frames_dropped = 0
        self.frames_dir = None
        self.capture_frames = None
        self.capture_names: list[str] = []
        self.periods: list[float] = []
        self.last_tick: float | None = None
        self.started = time.perf_counter()
        self.clock = "monotonic (time.perf_counter): one clock for every channel, no device clock"
        self.connected_at = time.time()
        self.observed = [[math.inf, -math.inf], [math.inf, -math.inf]]
        self.running = True
        self.reset_to(self.initial_pose(), announce=False)

    # -- what this rig is -------------------------------------------------------------

    def initial_pose(self) -> list[float]:
        return [float(ARENA / 2.0), float(ARENA / 2.0)]

    def capabilities(self) -> dict:
        return {
            "joints": 2,
            "gripper": False,
            # The environment gives one 2D position, so there is no gripper to command. A rig that
            # reported one would be a rig the reset call could not honour.
            "cameras": [CAMERA_ID],
            "reset": True,
            "capture": True,
            "sendAction": True,
            "simulation": True,
        }

    def start_distribution(self) -> dict:
        """Where this rig's takes actually begin, measured over fresh resets rather than declared.

        The environment decides where an episode starts, and a take that begins outside the spread it
        starts in is a take the policy was never demonstrated from — which is the whole reason the
        pre-release gate asks for distance from a start distribution. The seeds are fixed, so two
        connects of one build measure the same environment, and the episode is put back afterwards
        so measuring is never a reset a person did not ask for.
        """
        started = []
        for at in range(START_SAMPLES):
            observation, _info = self.env.reset(seed=START_SEED + at)
            started.append([float(observation[0]), float(observation[1])])
        self.observation, _info = self.env.reset(seed=self.episode + 1000)
        self.pending_action = None
        array = np.array(started, dtype=np.float64)
        means = array.mean(axis=0)
        spreads = array.std(axis=0)
        return {
            "samples": len(started),
            "joints": [
                {
                    "joint": f"effector.{axis}",
                    "mean": round(float(means[index]), 4),
                    "sd": round(float(spreads[index]), 4),
                }
                for index, axis in enumerate(("x", "y"))
            ],
        }

    def device(self) -> dict:
        """The device half of the record, measured now rather than remembered."""
        periods = list(self.periods)
        median = float(np.median(periods) * 1000.0) if periods else None
        tail = float(np.percentile(periods, 99) * 1000.0) if len(periods) > 8 else None
        return {
            "serials": {"arm": None, "leader": None, "gripper": None},
            "firmware": [],
            "jointZeroOffsets": None,
            "encoderResolution": None,
            "gearRatios": None,
            "declaredLimits": [
                {
                    "joint": "effector.x",
                    "declared": [0.0, ARENA],
                    "observed": None if math.isinf(self.observed[0][0]) else list(self.observed[0]),
                },
                {
                    "joint": "effector.y",
                    "declared": [0.0, ARENA],
                    "observed": None if math.isinf(self.observed[1][0]) else list(self.observed[1]),
                },
            ],
            "cameras": [
                {
                    "id": CAMERA_ID,
                    "serial": None,
                    "width": WIDTH,
                    "height": HEIGHT,
                    "fps": CAMERA_FPS,
                    "exposureMs": None,
                    "intrinsics": {
                        "fx": FOCAL_PX,
                        "fy": FOCAL_PX,
                        "cx": round(WIDTH / 2.0, 4),
                        "cy": round(HEIGHT / 2.0, 4),
                        "width": WIDTH,
                        "height": HEIGHT,
                        "distortion": [],
                    },
                    # The mapping is fixed by the environment this process made, so the date it was
                    # known is the date this rig connected. A simulated calibration cannot be older
                    # than the process that simulates it, and pretending otherwise would print an
                    # age for a camera that has no lens.
                    "intrinsicsAt": time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime(self.connected_at)),
                    "extrinsic": [
                        1.0, 0.0, 0.0, 0.0,
                        0.0, 1.0, 0.0, 0.0,
                        0.0, 0.0, 1.0, 0.0,
                        0.0, 0.0, 0.0, 1.0,
                    ],
                }
            ],
            "controlLoopPeriodMs": None if median is None else round(median, 3),
            "controlLoopTailMs": None if tail is None else round(tail, 3),
            "clockDomain": self.clock,
            "realtimePosture": (
                "not real time: the loop yields to the python interpreter and the operating system's "
                "scheduler, so the period below is what was kept rather than what was asked for"
            ),
            "kernel": f"{platform.system()} {platform.release()}",
        }

    # -- the loop ---------------------------------------------------------------------

    def reset_to(self, pose: list[float], announce: bool = True) -> dict:
        self.observation, _info = self.env.reset(seed=self.episode + 1000)
        # PushT's action is an absolute position, so the reset *is* an action towards the pose. The
        # approach is slow on purpose: a step straight there is a teleport, and a teleport is what a
        # real reset cannot do.
        target = np.array(pose, dtype=np.float64)
        current = np.array(self.observation[:2], dtype=np.float64)
        steps = 0
        for _ in range(40):
            delta = target - current
            if float(np.max(np.abs(delta))) < 2.0:
                break
            current = current + np.clip(delta, -12.0, 12.0)
            self.observation, _reward, _terminated, _truncated, _info = self.env.step(
                np.clip(current, 0.0, ARENA).tolist()
            )
            steps += 1
        self.pending_action = None
        result = {
            "episode": self.episode,
            "pose": [float(self.observation[0]), float(self.observation[1])],
            "approachSteps": steps,
            "gripperOpen": None,
        }
        if announce:
            self.episode += 1
        return result

    def begin_reset(self, pose: list[float]) -> dict:
        """Plan a reset and return at once; the loop carries it out a step at a time.

        PushT's action is an absolute position, so the reset is a sequence of actions towards the
        take's own first pose. Doing that inside one tick holds the loop for the length of the whole
        move, and the loop rate cell then says `slow` for a reset that worked and for one that hung
        with no way to tell them apart. Planned, the loop keeps its period and `progress` advancing is
        the difference between a slow arm and a stuck one.
        """
        target = [float(pose[0]), float(pose[1])]
        self.observation, _info = self.env.reset(seed=self.episode + 1000)
        self.reset_plan = {
            "target": target,
            "steps": 0,
            "stage": "returning",
            "started": time.perf_counter(),
        }
        self.pending_action = None
        return {
            "episode": self.episode,
            "pose": [float(self.observation[0]), float(self.observation[1])],
            "approachSteps": 0,
            "gripperOpen": None,
            "progress": 0.0,
            "stage": "returning",
            "done": False,
        }

    def advance_reset(self) -> None:
        """One step of the reset the plan holds, and the progress it reached."""
        plan = self.reset_plan
        if plan is None:
            return
        target = np.array(plan["target"], dtype=np.float64)
        current = np.array(self.observation[:2], dtype=np.float64)
        delta = target - current
        if float(np.max(np.abs(delta))) < 2.0:
            # The follower is at the take's first pose; a slow approach from here is the last stage,
            # and it ends with the gripper open rather than wherever the last take left it.
            self.reset_plan = None
            self.pending_action = None
            self.episode += 1
            return
        self.observation, _reward, _terminated, _truncated, _info = self.env.step(
            np.clip(current + np.clip(delta, -RESET_CLIP, RESET_CLIP), 0.0, ARENA).tolist()
        )
        plan["steps"] += 1

    def reset_progress(self) -> dict:
        """How far through the reset the plan is, as the state reports it."""
        plan = self.reset_plan
        if plan is None:
            return {"progress": 1.0, "stage": "done", "steps": 0}
        current = np.array(self.observation[:2], dtype=np.float64)
        start = np.array(plan["target"], dtype=np.float64)
        travelled = float(np.linalg.norm(start - current))
        # The distance the plan opened with is the reference: progress is how much of that it has
        # closed, clamped so a jittering arm cannot report more than it moved.
        total = max(plan.get("distance") or 0.0, 1e-6)
        # A plan that is still running never reads 100%: a hundred percent is the claim that the arm
        # is home, and until the plan is cleared the arm is still on its way.
        raw = min(0.99, max(0.0, 1.0 - travelled / total)) if plan.get("distance") else 0.0
        return {
            "progress": round(raw, 3),
            "stage": plan["stage"],
            "steps": plan["steps"],
        }

    def tick(self) -> None:
        """One period of the loop, and the interval it actually kept.

        The period recorded is the wall time since the previous tick, not the work inside this one:
        a loop that is asked for twenty hertz and keeps eighteen is slow, and a measurement of the
        work alone would hide the wait that made it slow. A step that overruns the period shows up
        as a longer interval, which is exactly the tail a control loop is judged on.
        """
        now = time.perf_counter()
        if self.last_tick is not None:
            self.periods.append(now - self.last_tick)
            if len(self.periods) > TAIL_SAMPLES:
                del self.periods[: len(self.periods) - TAIL_SAMPLES]
        self.last_tick = now
        try:
            command = self.commands.get_nowait()
        except queue.Empty:
            command = None
        if command is not None:
            self.handle(command)
            return
        if self.pending_reset is not None:
            pose = self.pending_reset
            self.pending_reset = None
            with self.lock:
                self.last_reset = self.begin_reset(pose)
            return
        if self.reset_plan is not None:
            with self.lock:
                self.advance_reset()
            return
        action = self.pending_action
        if action is None:
            return
        self.observation, _reward, _terminated, _truncated, info = self.env.step(action)
        # The success predicate is the environment's own, read from the step that just happened and
        # reported with the state so a gate can judge the buffer rather than the runner's summary.
        self.coverage = float(info.get("coverage", self.coverage))
        self.succeeded = bool(info.get("is_success", False))
        for axis in range(2):
            value = float(self.observation[axis])
            self.observed[axis][0] = min(self.observed[axis][0], value)
            self.observed[axis][1] = max(self.observed[axis][1], value)

    def render(self) -> np.ndarray:
        rgb = self.env.render()
        if rgb is None:
            raise RuntimeError("the environment rendered nothing: rgb_array returned None")
        small = np.ascontiguousarray(rgb[::DECIMATE, ::DECIMATE, :])
        if small.shape[0] != HEIGHT or small.shape[1] != WIDTH:
            raise RuntimeError(
                f"the environment rendered {rgb.shape[1]}x{rgb.shape[0]}, which decimates to "
                f"{small.shape[1]}x{small.shape[0]} rather than the {WIDTH}x{HEIGHT} this rig records"
            )
        return small

    def write_frame(self, directory: str, index: int) -> str:
        os.makedirs(directory, exist_ok=True)
        name = os.path.join(directory, f"{CAMERA_ID}-{index:06d}.png")
        with open(name + ".part", "wb") as handle:
            handle.write(png_bytes(self.render()))
        os.replace(name + ".part", name)
        self.frames_produced += 1
        return name

    def drop_ring(self, directory: str) -> None:
        """One frame per ring slot, so a reader that arrives late finds the newest and no pileup."""
        try:
            names = sorted(
                entry for entry in os.listdir(directory) if entry.startswith(CAMERA_ID) and entry.endswith(".png")
            )
        except OSError:
            return
        for name in names[:-RING]:
            try:
                os.remove(os.path.join(directory, name))
                self.frames_dropped += 1
            except OSError:
                pass

    # -- commands ---------------------------------------------------------------------

    def handle(self, command: dict) -> None:
        op = command.get("op")
        identifier = command.get("id")
        try:
            if op == "state":
                frame = self.frame
                self.frame = None
                with self.lock:
                    emit(
                        {
                            "id": identifier,
                            "kind": "state",
                            "at": round((time.perf_counter() - self.started) * 1000.0, 3),
                            "joints": [float(value) for value in self.observation[:2]],
                            "gripper": None,
                            "episode": self.episode,
                            "frame": frame,
                            "coverage": self.coverage,
                            "succeeded": self.succeeded,
                            "reset": self.reset_progress(),
                            "framesProduced": self.frames_produced,
                            "framesDropped": self.frames_dropped,
                            "periods": [round(value * 1000.0, 3) for value in self.periods[-64:]],
                        }
                    )
                return
            if op == "act":
                action = command.get("action") or []
                if not isinstance(action, list) or len(action) != 2:
                    emit({"id": identifier, "kind": "refused", "reason": "an action on this rig is two numbers, the effector's position in the arena"})
                    return
                values = [float(min(ARENA, max(0.0, float(value)))) for value in action]
                self.pending_action = values
                emit({"id": identifier, "kind": "acted", "accepted": True, "action": values})
                return
            if op == "startdistribution":
                with self.lock:
                    emit({"id": identifier, "kind": "start-distribution", **self.start_distribution()})
                return
            if op == "reset":
                pose = command.get("pose") or self.initial_pose()
                with self.lock:
                    result = self.begin_reset([float(pose[0]), float(pose[1])])
                    if self.reset_plan is not None:
                        current = np.array(self.observation[:2], dtype=np.float64)
                        self.reset_plan["distance"] = float(
                            np.linalg.norm(np.array(self.reset_plan["target"], dtype=np.float64) - current)
                        )
                self.frame = self.write_frame(self.frames_dir, self.frame_index) if self.frames_dir else None
                self.frame_index += 1
                emit({"id": identifier, "kind": "reset", **result})
                return
            if op == "capture":
                directory = str(command.get("dir"))
                count = int(command.get("frames") or 10)
                self.frames_dir = directory
                names = []
                for _ in range(count):
                    self.frame_index += 1
                    names.append(self.write_frame(directory, self.frame_index))
                    if self.pending_action is not None:
                        self.observation, _reward, _terminated, _truncated, _info = self.env.step(
                            self.pending_action
                        )
                    time.sleep(1.0 / CAMERA_FPS)
                self.drop_ring(directory)
                self.capture_names = names
                emit(
                    {
                        "id": identifier,
                        "kind": "captured",
                        "dir": directory,
                        "count": len(names),
                        "first": names[0] if names else None,
                        "last": names[-1] if names else None,
                        "fps": CAMERA_FPS,
                        "width": WIDTH,
                        "height": HEIGHT,
                    }
                )
                return
            if op == "camera":
                directory = command.get("dir")
                self.frames_dir = directory
                self.frame_index += 1
                self.frame = self.write_frame(directory, self.frame_index)
                self.drop_ring(directory)
                emit({"id": identifier, "kind": "frame", "index": self.frame_index, "path": self.frame})
                return
            emit({"id": identifier, "kind": "refused", "reason": f"unknown operation {op!r}"})
        except Exception as error:  # noqa: BLE001 - the message is the product
            emit({"id": identifier, "kind": "failed", "reason": f"{type(error).__name__}: {error}"})

    def serve(self) -> int:
        ticker = threading.Thread(target=self.loop, name="rig-loop", daemon=True)
        ticker.start()
        for line in sys.stdin:
            line = line.strip()
            if not line:
                continue
            try:
                command = json.loads(line)
            except json.JSONDecodeError as error:
                emit({"id": None, "kind": "refused", "reason": f"not a command: {error}"})
                continue
            op = command.get("op")
            if op == "connect":
                emit(
                    {
                        "id": command.get("id"),
                        "kind": "connected",
                        "env": ENV_ID,
                        "simulation": True,
                        "capabilities": self.capabilities(),
                        "device": self.device(),
                        "pid": os.getpid(),
                    }
                )
                continue
            if op == "capabilities":
                emit({"id": command.get("id"), "kind": "capabilities", **self.capabilities()})
                continue
            if op == "startdistribution":
                # It resets the environment, so it goes through the loop like every other env call.
                self.commands.put(command)
                continue
            if op == "record":
                emit(
                    {
                        "id": command.get("id"),
                        "kind": "record",
                        "device": self.device(),
                        "simulation": True,
                    }
                )
                continue
            if op == "close":
                emit({"id": command.get("id"), "kind": "closed"})
                self.env.close()
                return 0
            # Everything that touches the environment goes through the loop, so the loop's own
            # timing is measured over the work a take actually does.
            self.commands.put(command)
        return 0

    def loop(self) -> None:
        period = 1.0 / LOOP_HZ
        next_at = time.perf_counter()
        while True:
            self.tick()
            next_at += period
            slack = next_at - time.perf_counter()
            if slack > 0:
                time.sleep(slack)
            else:
                next_at = time.perf_counter()


def load_params(path: str | None) -> dict:
    if path is None:
        return {}
    with open(path, encoding="utf-8") as handle:
        return json.load(handle)


def make_env():
    """The environment, or a refusal naming the install rather than a traceback."""
    try:
        import gym_pusht  # noqa: F401
        import gymnasium
    except Exception as error:  # noqa: BLE001 - the message is the product
        emit(
            {
                "kind": "refused",
                "reason": f"gym-pusht is not installed in {sys.executable}: {type(error).__name__}: {error}",
            }
        )
        raise SystemExit(2)
    return gymnasium.make(ENV_ID, render_mode="rgb_array")


def main(argv: list[str]) -> int:
    config = argv[0] if argv else None
    os.environ.setdefault("SDL_VIDEODRIVER", "dummy")
    rig = Rig(config)
    return rig.serve()


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
