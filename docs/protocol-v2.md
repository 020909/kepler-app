# Simulator protocol, version 2

One JSON object per line in, one per line out. The desktop never imports MuJoCo; it writes a
request and reads an answer, with a timeout the caller also enforces by killing the process group.
Version 1 (`sim/load.py`) is still the approved executable-load path; version 2 is the stepping
session and does not replace it.

## Request

| Field | Type | Meaning |
| --- | --- | --- |
| `version` | `2` | Refused when it is not 2. |
| `id` | number | Echoed on the answer; answers may arrive out of order only if a caller pipelines, which it does not. |
| `op` | string | `load`, `run`, `reset`, `snapshot`, `restore`, `contacts`, `sensors`, `render`, `close`. |
| `timeout_ms` | number, optional | The worker arms `SIGALRM` for the duration of the operation. |
| `path` | string, `load` | An MJCF or URDF file, absolute. |
| `options` | object, `load` | `{solver: newton\|cg, integrator: euler\|rk4, iterations, timestep}`; used by the solver-variant comparison. |
| `steps` | number, `run` | How many `mj_step` calls. Bounded at 200,000. |
| `sample_every` | number, `run` | Keep one frame every N steps. Bounded at 10,000 frames. |
| `keyframe` | number, `reset` | A keyframe index, or omitted for `qpos0`. |
| `snapshot` | object, `restore` | The object a previous `snapshot` returned. |
| `ctrl` | number[], `run` | Control vector, exactly `nu` long; written before the first step. |
| `tool_body` | string, `run` | A body whose world position is returned as `tool` on the answer and each frame. |
| `ctrl_mode` | `hold` or `zero`, `run` | `hold` sets each position actuator to the joint's current `qpos` at the start of the run (and a tendon/motor to zero); `zero` sets every channel to zero. |
| `ctrl_offset` | `{joint, delta}`, `run` | With `hold`, adds `delta` to the actuator driving that joint. |
| `width`, `height` | number, `render` | Pixels, bounded at 1280x720. |

## Answer

Every answer carries `version: 2` and the request's `id`.

- `kind: "ok"` with the operation's fields.
- `kind: "refused"` with a closed `code` and a sentence in `reason`.

Each `run` frame also carries `ctrl`, `contact_depth` (the deepest penetration in metres, zero when nothing is inside anything) and `contact_count`.

`load` returns `nq`, `nv`, `nu`, `nsensor`, `nbody`, `timestep`, `bodies`, `joints`, `actuators`,
`sensors`, `keyframes`. `run` returns `frames` (each `{t, qpos, qvel, hash}`), `contacts`, `hash`,
`time`, and `nan: false`. `snapshot` returns `{t, qpos, qvel, act, hash}`. `restore` returns the
restored `hash`. `contacts` returns `{bodyA, bodyB, depth, force}` for at most 64 pairs. `sensors`
returns `{name, values}`. `render` returns `{width, height, rgb, png}`, both base64: the raw RGB triples and a PNG of the same frame.

## Codes

`BAD_REQUEST`, `MODEL_INVALID`, `PHYSICS_NAN`, `TIMEOUT`, `UNSUPPORTED`, `BOUND_REACHED`.
`WORKER_CRASHED` and `CANCELLED` are the caller's codes: the process cannot report its own death.

## Determinism

A `reset` restores `qpos0` (or a keyframe), zeroes `qvel`, `act` and `ctrl`, calls
`mj_forward`, and clears the warm-start buffer. Two processes given the same `load`, `reset` and
`run` print the same `hash`. The hash is sha256 over little-endian float64 `time`, `qpos` and
`qvel`, truncated to 16 hex characters.
