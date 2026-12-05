"""A stand-in GR00T policy server on GR00T's wire: ZeroMQ REP, msgpack-numpy,
{"endpoint": ..., "data": ...} → [ {"action.move": (horizon, 2)}, {} ]."""
import argparse
import msgpack
import msgpack_numpy as mnp
import numpy as np


def plan(pos, goal, horizon=4):
    """Four steps toward the goal, each re-aimed from where the last one lands."""
    steps = []
    for _ in range(horizon):
        step = np.clip(goal - pos, -0.1, 0.1)
        steps.append(step)
        pos = pos + step
    return np.asarray(steps, dtype=np.float32)
import zmq

parser = argparse.ArgumentParser()
parser.add_argument("--port", type=int, required=True)
args = parser.parse_args()

context = zmq.Context()
socket = context.socket(zmq.REP)
socket.bind(f"tcp://127.0.0.1:{args.port}")
print("ready", flush=True)
while True:
    request = msgpack.unpackb(socket.recv(), object_hook=mnp.decode, raw=False)
    endpoint = request.get("endpoint", "get_action")
    if endpoint == "get_modality_config":
        reply = {"video": [], "state": ["state.pos"], "action": ["action.move"]}
    elif endpoint == "reset":
        reply = {}
    elif endpoint == "get_action":
        obs = request["data"]["observation"]
        reply = [{"action.move": plan(np.asarray(obs["state.pos"], dtype=np.float64), np.asarray(obs["state.goal"], dtype=np.float64))}, {}]
    else:
        reply = {"error": f"Unknown endpoint: {endpoint}"}
    socket.send(msgpack.packb(reply, default=mnp.encode))
