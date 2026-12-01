#!/usr/bin/env python3
"""The stepping worker: MuJoCo behind a JSON line, one request at a time.

Protocol version 2 is documented in docs/protocol-v2.md. This process owns the model and the data,
and it never decides anything a caller should decide: a bad path is a refusal, a non-finite state is
a refusal, and a timeout is the caller killing the process group as well as the alarm below.
"""
from __future__ import annotations

import base64
import hashlib
import json
import math
import signal
import sys
from typing import Any

PROTOCOL_VERSION = 2
MAX_STEPS = 200_000
MAX_FRAMES = 10_000
MAX_CONTACTS = 64
MAX_WIDTH = 1280
MAX_HEIGHT = 720


class Refusal(Exception):
    def __init__(self, code: str, reason: str) -> None:
        super().__init__(reason)
        self.code = code
        self.reason = reason


class Timeout(Exception):
    pass


def _alarm(_signum: int, _frame: Any) -> None:
    raise Timeout()


def emit(payload: dict) -> None:
    payload.setdefault("version", PROTOCOL_VERSION)
    sys.stdout.write(json.dumps(payload, default=float) + "\n")
    sys.stdout.flush()


def refuse(identifier: object, code: str, reason: str) -> None:
    emit({"id": identifier, "kind": "refused", "code": code, "reason": reason})


def state_hash(model: Any, data: Any) -> str:
    import numpy as np

    parts = [np.float64(data.time).tobytes(), np.asarray(data.qpos, dtype=np.float64).tobytes(), np.asarray(data.qvel, dtype=np.float64).tobytes()]
    return hashlib.sha256(b"".join(parts)).hexdigest()[:16]


class Session:
    def __init__(self) -> None:
        import mujoco

        self.mujoco = mujoco
        self.model = None
        self.data = None
        self.keyframe = None

    def require(self) -> Any:
        if self.model is None or self.data is None:
            raise Refusal("BAD_REQUEST", "no model is loaded; send load first")
        return self.data

    def load(self, path: str, options: Any = None) -> dict:
        mujoco = self.mujoco
        try:
            model = mujoco.MjModel.from_xml_path(path)
        except Exception as error:  # noqa: BLE001 - the model library raises its own types
            raise Refusal("MODEL_INVALID", f"{path} did not load: {error}") from error
        if isinstance(options, dict):
            solver = options.get("solver")
            integrator = options.get("integrator")
            if solver == "newton":
                model.opt.solver = mujoco.mjtSolver.mjSOL_NEWTON
            elif solver == "cg":
                model.opt.solver = mujoco.mjtSolver.mjSOL_CG
            elif solver is not None:
                raise Refusal("BAD_REQUEST", f"solver {solver!r} is not newton or cg")
            if integrator == "euler":
                model.opt.integrator = mujoco.mjtIntegrator.mjINT_EULER
            elif integrator == "rk4":
                model.opt.integrator = mujoco.mjtIntegrator.mjINT_RK4
            elif integrator is not None:
                raise Refusal("BAD_REQUEST", f"integrator {integrator!r} is not euler or rk4")
            if isinstance(options.get("iterations"), int):
                model.opt.iterations = int(options["iterations"])
            if isinstance(options.get("timestep"), (int, float)):
                model.opt.timestep = float(options["timestep"])
        self.model = model
        self.data = mujoco.MjData(model)
        self.keyframe = 0 if model.nkey > 0 else None
        self.reset(None)
        return {
            "kind": "ok",
            "nq": int(model.nq),
            "nv": int(model.nv),
            "nu": int(model.nu),
            "nsensor": int(model.nsensor),
            "nbody": int(model.nbody),
            "timestep": float(model.opt.timestep),
            "bodies": [model.body(i).name for i in range(model.nbody)],
            "joints": [model.joint(i).name for i in range(model.njnt)],
            "actuators": [model.actuator(i).name for i in range(model.nu)],
            "sensors": [model.sensor(i).name for i in range(model.nsensor)],
            "keyframes": [model.key(i).name for i in range(model.nkey)],
        }

    def reset(self, keyframe: Any) -> dict:
        data = self.require()
        mujoco = self.mujoco
        model = self.model
        mujoco.mj_resetData(model, data)
        if isinstance(keyframe, int) and 0 <= keyframe < model.nkey:
            mujoco.mj_resetDataKeyframe(model, data, keyframe)
        elif self.keyframe is not None and model.nkey > 0:
            mujoco.mj_resetDataKeyframe(model, data, self.keyframe)
        # mj_resetData already zeroed act and ctrl; a keyframe set them to the pose's own values.
        # Zeroing here again undid the hover keyframe, which is how a hovering drone fell.
        mujoco.mj_forward(model, data)
        return {"kind": "ok", "hash": state_hash(model, data), "time": float(data.time)}

    def run(self, steps: Any, sample_every: Any, ctrl: Any = None, tool_body: Any = None, ctrl_mode: Any = None, ctrl_offset: Any = None) -> dict:
        data = self.require()
        mujoco = self.mujoco
        if not isinstance(steps, int) or steps < 0 or steps > MAX_STEPS:
            raise Refusal("BOUND_REACHED", f"steps must be 0..{MAX_STEPS}")
        every = sample_every if isinstance(sample_every, int) and sample_every > 0 else max(1, steps // 300)
        if ctrl is not None:
            if not isinstance(ctrl, list) or len(ctrl) != int(self.model.nu):
                raise Refusal("BAD_REQUEST", f"ctrl must be {int(self.model.nu)} numbers")
            data.ctrl[:] = [float(value) for value in ctrl]
        if ctrl_mode == "hold":
            # A position actuator's control is a target angle, so holding the pose the model is in at
            # the start of this run is the smallest controller that stands a humanoid up. A motor or
            # tendon actuator gets zero.
            mujoco = self.mujoco
            model = self.model
            targets = [0.0] * int(model.nu)
            for index in range(int(model.nu)):
                if model.actuator_trntype[index] == mujoco.mjtTrn.mjTRN_JOINT:
                    joint = int(model.actuator_trnid[index, 0])
                    targets[index] = float(data.qpos[model.jnt_qposadr[joint]])
            if isinstance(ctrl_offset, dict):
                joint_name = ctrl_offset.get("joint")
                delta = float(ctrl_offset.get("delta", 0.0))
                joint_id = mujoco.mj_name2id(model, mujoco.mjtObj.mjOBJ_JOINT, str(joint_name))
                if joint_id < 0:
                    raise Refusal("BAD_REQUEST", f"no joint named {joint_name}")
                for index in range(int(model.nu)):
                    if model.actuator_trntype[index] == mujoco.mjtTrn.mjTRN_JOINT and int(model.actuator_trnid[index, 0]) == joint_id:
                        targets[index] += delta
            data.ctrl[:] = targets
        elif ctrl_mode == "zero":
            data.ctrl[:] = [0.0] * int(self.model.nu)
        tool_index = None
        if isinstance(tool_body, str):
            tool_index = self.mujoco.mj_name2id(self.model, self.mujoco.mjtObj.mjOBJ_BODY, tool_body)
            if tool_index < 0:
                raise Refusal("BAD_REQUEST", f"no body named {tool_body}")
        frames = []
        for index in range(steps):
            mujoco.mj_step(self.model, data)
            if (index + 1) % every == 0 or index == steps - 1:
                if not all(math.isfinite(value) for value in data.qpos) or not all(math.isfinite(value) for value in data.qvel):
                    raise Refusal("PHYSICS_NAN", f"the state stopped being finite at step {index + 1}")
                if len(frames) >= MAX_FRAMES:
                    raise Refusal("BOUND_REACHED", f"more than {MAX_FRAMES} frames requested")
                frame = {
                    "t": float(data.time),
                    "qpos": [float(value) for value in data.qpos],
                    "qvel": [float(value) for value in data.qvel],
                    "ctrl": [float(value) for value in data.ctrl],
                    "contact_depth": max((max(0.0, -float(data.contact[i].dist)) for i in range(data.ncon)), default=0.0),
                    "contact_count": int(data.ncon),
                    "hash": state_hash(self.model, data),
                }
                if tool_index is not None:
                    frame["tool"] = [float(value) for value in data.xpos[tool_index]]
                frames.append(frame)
        if not frames:
            # run(0) is how a caller reads the state after a reset; without this it would get an
            # empty frame list and no way to compare a start with an end.
            frame = {
                "t": float(data.time),
                "qpos": [float(value) for value in data.qpos],
                "qvel": [float(value) for value in data.qvel],
                "ctrl": [float(value) for value in data.ctrl],
                "contact_depth": max((max(0.0, -float(data.contact[i].dist)) for i in range(data.ncon)), default=0.0),
                "contact_count": int(data.ncon),
                "hash": state_hash(self.model, data),
            }
            if tool_index is not None:
                frame["tool"] = [float(value) for value in data.xpos[tool_index]]
            frames.append(frame)
        answer = {"kind": "ok", "frames": frames, "contacts": len(data.contact), "hash": state_hash(self.model, data), "time": float(data.time), "nan": False}
        if tool_index is not None:
            answer["tool"] = [float(value) for value in data.xpos[tool_index]]
        return answer

    def snapshot(self) -> dict:
        data = self.require()
        return {
            "kind": "ok",
            "snapshot": {
                "t": float(data.time),
                "qpos": [float(value) for value in data.qpos],
                "qvel": [float(value) for value in data.qvel],
                "act": [float(value) for value in data.act] if self.model.na > 0 else [],
                "hash": state_hash(self.model, data),
            },
        }

    def restore(self, snapshot: Any) -> dict:
        data = self.require()
        if not isinstance(snapshot, dict):
            raise Refusal("BAD_REQUEST", "restore needs the snapshot object a snapshot call returned")
        try:
            data.time = float(snapshot["t"])
            data.qpos[:] = [float(value) for value in snapshot["qpos"]]
            data.qvel[:] = [float(value) for value in snapshot["qvel"]]
            if self.model.na > 0 and snapshot.get("act"):
                data.act[:] = [float(value) for value in snapshot["act"]]
        except (KeyError, TypeError, ValueError) as error:
            raise Refusal("BAD_REQUEST", f"the snapshot could not be restored: {error}") from error
        self.mujoco.mj_forward(self.model, data)
        return {"kind": "ok", "hash": state_hash(self.model, data), "time": float(data.time)}

    def contacts(self) -> dict:
        data = self.require()
        model = self.model
        import numpy as np

        pairs = []
        force = np.zeros((6, 1), dtype=np.float64)
        for index in range(min(data.ncon, MAX_CONTACTS)):
            contact = data.contact[index]
            self.mujoco.mj_contactForce(model, data, index, force)
            pairs.append({
                "bodyA": model.body(model.geom_bodyid[contact.geom1]).name,
                "bodyB": model.body(model.geom_bodyid[contact.geom2]).name,
                "depth": float(contact.dist),
                "force": [float(value) for value in force.reshape(-1)],
            })
        return {"kind": "ok", "contacts": pairs, "count": len(pairs)}

    def sensors(self) -> dict:
        data = self.require()
        model = self.model
        values = []
        for index in range(model.nsensor):
            sensor = model.sensor(index)
            dimension = int(model.sensor_dim[index])
            values.append({"name": sensor.name, "values": [float(value) for value in data.sensordata[sensor.adr : sensor.adr + dimension]]})
        return {"kind": "ok", "sensors": values}

    @staticmethod
    def png(rgb: bytes, width: int, height: int) -> bytes:
        import struct
        import zlib

        raw = b"".join(b"\x00" + rgb[row * width * 3 : (row + 1) * width * 3] for row in range(height))

        def chunk(kind: bytes, body: bytes) -> bytes:
            return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body) & 0xFFFFFFFF)

        header = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
        return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")

    def render(self, width: Any, height: Any) -> dict:
        data = self.require()
        if not isinstance(width, int) or not isinstance(height, int) or width <= 0 or height <= 0 or width > MAX_WIDTH or height > MAX_HEIGHT:
            raise Refusal("BOUND_REACHED", f"render is {MAX_WIDTH}x{MAX_HEIGHT} at most")
        try:
            renderer = self.mujoco.Renderer(self.model, height=height, width=width)
            renderer.update_scene(data)
            image = renderer.render()
            renderer.close()
        except Exception as error:  # noqa: BLE001 - a missing GL context is a refusal
            raise Refusal("UNSUPPORTED", f"offscreen rendering is not available here: {error}") from error
        rgb = image.tobytes()
        return {
            "kind": "ok",
            "width": width,
            "height": height,
            "rgb": base64.b64encode(rgb).decode("ascii"),
            "png": base64.b64encode(self.png(rgb, width, height)).decode("ascii"),
        }


def handle(session: Session, request: dict) -> None:
    identifier = request.get("id")
    operation = request.get("op")
    if request.get("version") != PROTOCOL_VERSION:
        refuse(identifier, "BAD_REQUEST", f"this worker speaks protocol {PROTOCOL_VERSION}")
        return
    timeout = request.get("timeout_ms")
    if isinstance(timeout, (int, float)) and timeout > 0:
        signal.setitimer(signal.ITIMER_REAL, float(timeout) / 1000.0)
    try:
        if operation == "load":
            answer = session.load(str(request.get("path", "")), request.get("options"))
        elif operation == "run":
            answer = session.run(request.get("steps"), request.get("sample_every"), request.get("ctrl"), request.get("tool_body"), request.get("ctrl_mode"), request.get("ctrl_offset"))
        elif operation == "reset":
            answer = session.reset(request.get("keyframe"))
        elif operation == "snapshot":
            answer = session.snapshot()
        elif operation == "restore":
            answer = session.restore(request.get("snapshot"))
        elif operation == "contacts":
            answer = session.contacts()
        elif operation == "sensors":
            answer = session.sensors()
        elif operation == "render":
            answer = session.render(request.get("width"), request.get("height"))
        elif operation == "close":
            answer = {"kind": "ok", "closing": True}
        else:
            raise Refusal("UNSUPPORTED", f"op {operation!r} is not in protocol 2")
        answer["id"] = identifier
        emit(answer)
        if operation == "close":
            raise SystemExit(0)
    except Refusal as refusal:
        refuse(identifier, refusal.code, refusal.reason)
    except Timeout:
        refuse(identifier, "TIMEOUT", "the operation exceeded its timeout")
    except SystemExit:
        raise
    except Exception as error:  # noqa: BLE001 - an unexpected failure is a refusal, not a hang
        refuse(identifier, "UNSUPPORTED", f"the worker failed: {error}")
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)


def main() -> int:
    signal.signal(signal.SIGALRM, _alarm)
    session = Session()
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            request = json.loads(line)
        except json.JSONDecodeError as error:
            refuse(None, "BAD_REQUEST", f"the request is not JSON: {error}")
            continue
        handle(session, request)
    return 0


if __name__ == "__main__":
    sys.exit(main())