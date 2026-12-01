#!/usr/bin/env python3
"""The physics backend: one MuJoCo model, stepped on request, spoken to in JSON lines.

This is the second simulator this build has, and it is deliberately the same shape as the first one
in `sim/rig.py` — commands in on stdin, one answer out per line on stdout — because the application
already knows how to talk to a process that answers that way. What changes is what happens between
the command and the answer: a real contact model, a real gripper closing on the object, and a state
that is read out of the simulator rather than out of the plan.

The protocol:

    {"id": 1, "op": "probe"}                                  -> {"kind": "probed", ...}
    {"id": 2, "op": "load", "xml": "<mujoco ...>",
     "tool_link": "moving_jaw_so101_v1_link"}                 -> {"kind": "loaded", ...}
    {"id": 3, "op": "reset", "joints": [...], "cup": [x,y,z],
     "slides": {"drawer": 0.05},
     "params": {"friction": 1.0, "cupMassKg": 0.12, "gain": 200}}
                                                              -> {"kind": "state", ...}
    {"id": 4, "op": "step", "ctrl": [...], "frames": 1}       -> {"kind": "state", ...}
    {"id": 5, "op": "close"}                                  -> exits 0

The `tool_link` is optional and defaults to the jaw body this build has always read. The name
must be a body in the scene; a name the scene does not contain is refused by name rather than
quietly falling back, because a tip read off the wrong body is a number about nothing.

A command that cannot be honoured answers `{"id": n, "kind": "refused", "reason": "..."}`, and a
`reset` whose joint vector does not match the model's own arm joints is refused rather than padded,
because a reset that silently leaves one joint where the last episode left it is a dataset with a
hidden state in it.

**What the state contains, and why each field exists.** `qpos` is the arm's six joints as the
simulator has them *after* the step: a demonstration recorded from this is what the arm did, not what
the controller asked for. `cup` is the object's own world position, read from its free joint. `slides`
is every other jointed body's value, so the drawer's opening is measured rather than assumed.
`contacts` counts the contacts the object is part of, and `held` says whether any of them is with a
jaw face — the difference between a hand that closed on the object and one that closed on air.
"""
from __future__ import annotations

import json
import sys

import numpy as np

SUBSTEPS = 20

# A contact deeper than this, paired with a move larger than this in one substep, is the solver
# pushing a body out of another rather than a body moving under its own dynamics.
EJECTION_DEPTH_M = 0.002
EJECTION_MOVE_M = 0.003

ARM_JOINTS = ("shoulder_pan", "shoulder_lift", "elbow_flex", "wrist_flex", "wrist_roll", "gripper")
OBJECT = "cup"
TOOL_LINK = "moving_jaw_so101_v1_link"
# The jaw proxy's own tip, in the jaw link's frame: the point the kinematic plan calls the tool.
TOOL_TIP = (0.0, 0.0, 0.045)


def emit(payload: dict) -> None:
    sys.stdout.write(json.dumps(payload, default=float) + "\n")
    sys.stdout.flush()


def refuse(identifier: object, reason: str) -> None:
    emit({"id": identifier, "kind": "refused", "reason": reason})


class Sim:
    """The model, the data, and the small amount of state a reset has to write."""

    def __init__(self) -> None:
        self.mujoco = None
        self.model = None
        self.data = None
        self.arm = []
        self.object_body = None
        # The cup's compiled mass and inertia, kept so a reset can scale from the base rather than
        # from whatever the previous episode left behind.
        self.object_mass0 = None
        self.object_inertia0 = None
        self.tool_body = None
        self.slide_joints = []
        self.jaw_faces = []
        # The warning counters are cumulative; a delta is what says an event happened this frame.
        self.warning_prev = []
        # Ejections seen since the last state line, so the reader gets them with the frame they hit.
        self.events = []
        # The worst substep in the frame just stepped: a frame is 20 substeps, and a legitimate drop
        # moves millimetres per frame but micrometres per substep.
        self.step_max_move = 0.0
        self.step_worst_depth = 0.0

    def probe(self, identifier: object) -> None:
        try:
            import mujoco  # noqa: F401
        except Exception as error:  # noqa: BLE001 - the message is the product
            refuse(identifier, f"mujoco is not installed in {sys.executable}: {type(error).__name__}: {error}")
            return
        import mujoco

        emit({"id": identifier, "kind": "probed", "simulator": "MuJoCo", "version": mujoco.__version__, "python": sys.executable})

    def load(self, identifier: object, xml: str, tool_link: object = None) -> None:
        try:
            import mujoco
        except Exception as error:  # noqa: BLE001
            refuse(identifier, f"mujoco is not installed in {sys.executable}: {type(error).__name__}: {error}")
            return
        try:
            model = mujoco.MjModel.from_xml_string(xml)
        except Exception as error:  # noqa: BLE001
            refuse(identifier, f"the scene did not compile in MuJoCo: {type(error).__name__}: {error}")
            return
        # The caller may name the body the tool tip is measured at. An absent or empty name keeps the
        # jaw this build has always read; a name the scene does not contain is refused by name rather
        # than quietly falling back, because a tip read off the wrong body is a number about nothing.
        requested = tool_link if isinstance(tool_link, str) and tool_link.strip() else TOOL_LINK
        try:
            tool_body = model.body(requested).id
        except Exception:  # noqa: BLE001 - the refusal is the product
            refuse(identifier, f"the scene has no body {requested!r} to use as the tool link")
            return
        self.mujoco = mujoco
        self.model = model
        self.data = mujoco.MjData(model)
        self.arm = [model.joint(name).id for name in ARM_JOINTS]
        self.object_body = model.body(OBJECT).id
        self.object_mass0 = float(model.body_mass[self.object_body])
        self.object_inertia0 = model.body_inertia[self.object_body].copy()
        self.tool_body = tool_body
        self.warning_prev = [int(warning.number) for warning in self.data.warning]
        self.events = []
        self.slide_joints = [
            joint
            for joint in range(model.njnt)
            if model.jnt_type[joint] == mujoco.mjtJoint.mjJNT_SLIDE and model.joint(joint).name not in ("jaw_slide", "jaw_slide_b")
        ]
        self.jaw_faces = {model.geom(name).id for name in ("jaw_fixed_face", "jaw_moving_face") if name in self._geom_names()}
        emit(
            {
                "id": identifier,
                "kind": "loaded",
                "bodies": int(model.nbody),
                "nq": int(model.nq),
                "nu": int(model.nu),
                "timestep": float(model.opt.timestep),
                "substeps": SUBSTEPS,
                "joints": [str(model.joint(joint).name) for joint in self.arm],
            }
        )

    def _geom_names(self) -> set:
        return {self.model.geom(geom).name for geom in range(self.model.ngeom)}

    def reset(self, identifier: object, command: dict) -> None:
        model, data = self.model, self.data
        if model is None:
            refuse(identifier, "no scene is loaded: send load before reset")
            return
        joints = command.get("joints")
        if not isinstance(joints, list) or len(joints) != len(self.arm):
            refuse(identifier, f"a reset needs {len(self.arm)} arm joint values and this one carries {0 if not isinstance(joints, list) else len(joints)}")
            return
        cup = command.get("cup")
        if not isinstance(cup, list) or len(cup) != 3:
            refuse(identifier, "a reset needs the object's world position as three numbers")
            return
        params = command.get("params") or {}
        friction = params.get("friction")
        mass = params.get("cupMassKg")
        gain = params.get("gain")
        if not all(isinstance(value, (int, float)) and value > 0 for value in (friction, mass, gain)):
            refuse(identifier, "a reset needs positive friction, cupMassKg and gain")
            return
        self.mujoco.mj_resetData(model, data)
        # The draw is applied to the compiled model, not written into a second scene file: one file
        # steps every episode and the parameters that changed are the ones the report prints.
        for geom in range(model.ngeom):
            if model.body(model.geom_bodyid[geom]).name == OBJECT:
                model.geom_friction[geom][0] = float(friction)
        model.body_mass[self.object_body] = float(mass)
        # Scale from the compiled base, never from the current value. Multiplying the current
        # inertia by the ratio on every reset compounds across episodes: the two hundredth episode
        # was not the same cup as the first, and an evaluation inherited whatever the demonstrations
        # before it had done to the model. A reset has to be the same starting world every time.
        scale = float(mass) / max(1e-9, float(self.object_mass0 or mass))
        model.body_inertia[self.object_body] = self.object_inertia0 * scale
        for actuator in range(model.nu):
            name = model.actuator(actuator).name
            if name.endswith("_motor"):
                model.actuator_gainprm[actuator][0] = float(gain)
                model.actuator_biasprm[actuator][1] = -float(gain)
                model.actuator_biasprm[actuator][2] = -float(gain) * float(params.get("dampingRatio") or 0.04)
        for index, joint in enumerate(self.arm):
            name = str(model.joint(joint).name)
            if name == "gripper":
                data.qpos[model.jnt_qposadr[joint]] = float(joints[index])
            else:
                data.qpos[model.jnt_qposadr[joint]] = float(joints[index])
        free = model.jnt_qposadr[model.joint(f"{OBJECT}_free").id]
        data.qpos[free : free + 3] = [float(cup[0]), float(cup[1]), float(cup[2])]
        data.qpos[free + 3 : free + 7] = [1.0, 0.0, 0.0, 0.0]
        for name, value in (command.get("slides") or {}).items():
            joint = model.joint(f"{name}_slide").id
            data.qpos[model.jnt_qposadr[joint]] = float(value)
        ctrl = command.get("ctrl") or joints
        data.ctrl[:] = 0.0
        for index, joint in enumerate(self.arm):
            data.ctrl[index] = float(ctrl[index])
        for joint in self.slide_joints:
            actuator = next((a for a in range(model.nu) if model.actuator(a).name == f"{model.joint(joint).name.rsplit('_slide', 1)[0]}_hold"), None)
            if actuator is not None:
                data.ctrl[actuator] = float(data.qpos[model.jnt_qposadr[joint]])
        self.mujoco.mj_forward(model, data)
        self.warning_prev = [int(warning.number) for warning in data.warning]
        self.events = []
        self.step_max_move = 0.0
        self.step_worst_depth = 0.0
        self.state(identifier)

    def step(self, identifier: object, command: dict) -> None:
        model, data = self.model, self.data
        if model is None:
            refuse(identifier, "no scene is loaded: send load before step")
            return
        ctrl = command.get("ctrl")
        if not isinstance(ctrl, list) or len(ctrl) < len(self.arm):
            refuse(identifier, f"a step needs at least {len(self.arm)} control values")
            return
        for index in range(len(self.arm)):
            data.ctrl[index] = float(ctrl[index])
        self.events = []
        self.step_max_move = 0.0
        self.step_worst_depth = 0.0
        for _ in range(int(command.get("frames") or 1) * SUBSTEPS):
            before = np.array(data.xpos[self.object_body], dtype=float)
            self.mujoco.mj_step(model, data)
            after = np.array(data.xpos[self.object_body], dtype=float)
            move = float(np.linalg.norm(after - before))
            self.step_max_move = max(self.step_max_move, move)
            worst = 0.0
            other = None
            for index in range(data.ncon):
                contact = data.contact[index]
                owners = {int(model.geom_bodyid[int(contact.geom1)]), int(model.geom_bodyid[int(contact.geom2)])}
                if self.object_body not in owners:
                    continue
                depth = float(contact.dist)
                if depth < worst:
                    worst = depth
                    partner = int(contact.geom2) if int(model.geom_bodyid[int(contact.geom1)]) == self.object_body else int(contact.geom1)
                    other = str(model.body(int(model.geom_bodyid[partner])).name)
            self.step_worst_depth = min(self.step_worst_depth, worst)
            if worst <= -EJECTION_DEPTH_M and move >= EJECTION_MOVE_M and len(self.events) < 8:
                self.events.append(
                    {
                        "kind": "ejection",
                        "body": OBJECT,
                        "at": float(data.time),
                        "distanceM": move,
                        "penetrationM": worst,
                        "withBody": other,
                    }
                )
        self.state(identifier)

    def state(self, identifier: object) -> None:
        model, data = self.model, self.data
        qpos = [float(data.qpos[model.jnt_qposadr[joint]]) for joint in self.arm]
        cup = data.xpos[self.object_body]
        tool = data.xpos[self.tool_body] + data.xmat[self.tool_body].reshape(3, 3) @ TOOL_TIP
        contact_rows = []
        held = False
        for index in range(data.ncon):
            contact = data.contact[index]
            pair = {int(contact.geom1), int(contact.geom2)}
            owners = {int(model.geom_bodyid[int(contact.geom1)]), int(model.geom_bodyid[int(contact.geom2)])}
            if self.object_body not in owners:
                continue
            if pair & self.jaw_faces:
                held = True
            force = np.zeros(6)
            try:
                self.mujoco.mj_contactForce(model, data, index, force)
            except Exception:  # noqa: BLE001 - a force that cannot be read is not a reason to lose the contact
                force = np.zeros(6)
            contact_rows.append(
                {
                    "geomA": str(model.geom(int(contact.geom1)).name),
                    "geomB": str(model.geom(int(contact.geom2)).name),
                    "bodyA": str(model.body(int(model.geom_bodyid[int(contact.geom1)])).name),
                    "bodyB": str(model.body(int(model.geom_bodyid[int(contact.geom2)])).name),
                    "dist": float(contact.dist),
                    "pos": [float(value) for value in contact.pos],
                    "normal": [float(value) for value in contact.frame[:3]],
                    "force": [float(value) for value in force],
                }
            )
        warnings = [int(warning.number) for warning in data.warning]
        if len(self.warning_prev) != len(warnings):
            self.warning_prev = [0 for _ in warnings]
        delta = [current - previous for current, previous in zip(warnings, self.warning_prev)]
        self.warning_prev = warnings
        solver = {
            "iterations": int(max(data.solver_niter)) if len(data.solver_niter) > 0 else 0,
            "nefc": int(data.nefc),
            "ncon": int(data.ncon),
            "warnings": warnings,
            "warningsDelta": delta,
        }
        slides = {}
        for joint in self.slide_joints:
            slides[str(model.joint(joint).name).rsplit("_slide", 1)[0]] = float(data.qpos[model.jnt_qposadr[joint]])
        emit(
            {
                "id": identifier,
                "kind": "state",
                "qpos": qpos,
                "cup": [float(cup[0]), float(cup[1]), float(cup[2])],
                "tool": [float(tool[0]), float(tool[1]), float(tool[2])],
                "slides": slides,
                "contacts": len(contact_rows),
                "contactPairs": contact_rows,
                "solver": solver,
                "events": self.events,
                "maxSubstepMoveM": self.step_max_move,
                "maxContactDepthM": self.step_worst_depth,
                "held": held,
                "time": float(data.time),
            }
        )
        self.events = []
        self.step_max_move = 0.0
        self.step_worst_depth = 0.0


def main() -> int:
    sim = Sim()
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            command = json.loads(line)
        except json.JSONDecodeError as error:
            refuse(None, f"not a command: {error}")
            continue
        identifier = command.get("id")
        op = command.get("op")
        try:
            if op == "probe":
                sim.probe(identifier)
            elif op == "load":
                sim.load(identifier, str(command.get("xml") or ""), command.get("tool_link"))
            elif op == "reset":
                sim.reset(identifier, command)
            elif op == "step":
                sim.step(identifier, command)
            elif op == "close":
                emit({"id": identifier, "kind": "closed"})
                return 0
            else:
                refuse(identifier, f"unknown operation {op!r}")
        except Exception as error:  # noqa: BLE001 - the message is the product
            refuse(identifier, f"{type(error).__name__}: {error}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
