"""A stand-in openpi policy server, on openpi's own wire: metadata on connect, then
{"actions": (horizon, 2)} for each observation. `--skill bad` sends actions away from the goal."""
import argparse
import msgpack
import numpy as np


def plan(pos, goal, horizon=4):
    """Four steps toward the goal, each re-aimed from where the last one lands."""
    steps = []
    for _ in range(horizon):
        step = np.clip(goal - pos, -0.1, 0.1)
        steps.append(step)
        pos = pos + step
    return np.asarray(steps, dtype=np.float32)
from websockets.sync.server import serve

import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[2] / "sim"))
from kepler_policy_eval import _openpi_pack, _openpi_unpack  # noqa: E402

parser = argparse.ArgumentParser()
parser.add_argument("--port", type=int, required=True)
parser.add_argument("--skill", default="good")
args = parser.parse_args()


def handler(ws):
    ws.send(msgpack.packb({"policy": "stub-openpi", "skill": args.skill}, default=_openpi_pack))
    for message in ws:
        obs = msgpack.unpackb(message, object_hook=_openpi_unpack)
        chunk = plan(np.asarray(obs["observation/state"], dtype=np.float64), np.asarray(obs["observation/goal"], dtype=np.float64))
        if args.skill == "bad":
            chunk = -chunk
        ws.send(msgpack.packb({"actions": chunk}, default=_openpi_pack))


with serve(handler, "127.0.0.1", args.port, compression=None, max_size=None) as server:
    print("ready", flush=True)
    server.serve_forever()
