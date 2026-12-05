"""Kepler's evaluation driver for a served policy on any gymnasium environment (K31).

A team serves its model the way it already does, and Kepler talks to it:

  openpi   WebSocket, msgpack with openpi's numpy encoding: the server sends its metadata on
           connect, then each observation dict gets back {"actions": (horizon, dim)}. This is the
           protocol of pi0/pi05 and of the RoboCasa, BEHAVIOR and Isaac Lab-Arena clients.
  gr00t    ZeroMQ REQ/REP, msgpack with msgpack-numpy: {"endpoint": "get_action", "data":
           {"observation": ..., "options": None}} gets back [action, info] (NVIDIA Isaac-GR00T).

The wire code follows each project's own client (openpi_client/msgpack_numpy.py and
websocket_client_policy.py, Apache-2.0; gr00t/policy/server_client.py, Apache-2.0); it is
re-written here so a job needs only msgpack, numpy, websockets and pyzmq, not either framework.

The environment is `gymnasium.make(env_id)` after importing its package. An episode succeeds when
any step's info says so (`is_success`, as gymnasium-robotics does, or `success`, as ManiSkill
does). Each episode is written as one row in the same shape the LeRobot driver writes, and a
round's summary as an `eval_info.json` in LeRobot's shape, so Kepler scores both the same way.

Configuration comes as JSON in KEPLER_POLICY_EVAL:
  {"label", "env": {"package", "id", "kwargs", "maxSteps"}, "policy": {"protocol", "url",
   "apiToken", "obsMap", "prompt", "replanEvery", "actionKey", "nest"}, "episodes", "seed", "offset",
   "out", "rows"}
"""

import hashlib
import importlib
import json
import os
import pathlib
import sys
import time

import numpy as np


# openpi's numpy encoding -------------------------------------------------------------------------

def _openpi_pack(obj):
    if isinstance(obj, (np.ndarray, np.generic)) and obj.dtype.kind in ("V", "O", "c"):
        raise ValueError(f"Unsupported dtype: {obj.dtype}")
    if isinstance(obj, np.ndarray):
        return {b"__ndarray__": True, b"data": obj.tobytes(), b"dtype": obj.dtype.str, b"shape": obj.shape}
    if isinstance(obj, np.generic):
        return {b"__npgeneric__": True, b"data": obj.item(), b"dtype": obj.dtype.str}
    return obj


def _openpi_unpack(obj):
    if b"__ndarray__" in obj:
        return np.ndarray(buffer=obj[b"data"], dtype=np.dtype(obj[b"dtype"]), shape=obj[b"shape"])
    if b"__npgeneric__" in obj:
        return np.dtype(obj[b"dtype"]).type(obj[b"data"])
    return obj


class OpenPiClient:
    """openpi's WebSocket policy client, wire-compatible with WebsocketClientPolicy."""

    def __init__(self, url, api_key=None, timeout=60.0):
        import msgpack
        import websockets.sync.client

        self._msgpack = msgpack
        self._packer = msgpack.Packer(default=_openpi_pack)
        uri = url if url.startswith("ws") else f"ws://{url}"
        headers = {"Authorization": f"Api-Key {api_key}"} if api_key else None
        deadline = time.time() + timeout
        while True:
            try:
                # Newer websockets warns unless connect() is entered as a context; older ones have no
                # `legacy` switch. Entering it by hand works on both and keeps the socket open.
                self._ws = websockets.sync.client.connect(uri, compression=None, max_size=None, additional_headers=headers).__enter__()
                break
            except (ConnectionRefusedError, OSError):
                if time.time() > deadline:
                    raise
                time.sleep(1.0)
        self.metadata = msgpack.unpackb(self._ws.recv(), object_hook=_openpi_unpack)

    def infer(self, obs):
        self._ws.send(self._packer.pack(obs))
        response = self._ws.recv()
        if isinstance(response, str):
            raise RuntimeError(f"Error in inference server:\n{response}")
        return self._msgpack.unpackb(response, object_hook=_openpi_unpack)

    def reset(self):
        pass

    def close(self):
        self._ws.close()


class Gr00tClient:
    """GR00T's ZeroMQ policy client, wire-compatible with gr00t.policy.server_client.PolicyClient."""

    def __init__(self, url, api_key=None, timeout=60.0):
        import msgpack
        import msgpack_numpy
        import zmq

        self._msgpack = msgpack
        self._mnp = msgpack_numpy
        self._api_key = api_key
        self._context = zmq.Context()
        self._socket = self._context.socket(zmq.REQ)
        self._socket.setsockopt(zmq.RCVTIMEO, int(timeout * 1000))
        self._socket.setsockopt(zmq.LINGER, 0)
        self._socket.connect(url if url.startswith("tcp://") else f"tcp://{url}")
        self.metadata = self._call("get_modality_config", None, requires_input=False)

    def _encode(self, obj):
        if isinstance(obj, np.ndarray) and obj.dtype.kind == "O":
            raise TypeError("Refusing to encode an object-dtype array")
        return self._mnp.encode(obj)

    def _decode(self, obj):
        if isinstance(obj, dict):
            nd = obj.get(b"nd", obj.get("nd"))
            kind = obj.get(b"kind", obj.get("kind"))
            if nd and kind in (b"O", "O"):
                raise ValueError("Refusing a pickle-bearing array from the server")
        return self._mnp.decode(obj)

    def _call(self, endpoint, data, requires_input=True):
        request = {"endpoint": endpoint}
        if requires_input:
            request["data"] = data
        if self._api_key:
            request["api_token"] = self._api_key
        self._socket.send(self._msgpack.packb(request, default=self._encode))
        message = self._socket.recv()
        if message == b"ERROR":
            raise RuntimeError("Server error. Make sure the GR00T policy server is running.")
        response = self._msgpack.unpackb(message, object_hook=self._decode, raw=False)
        if isinstance(response, dict) and "error" in response:
            raise RuntimeError(f"Server error: {response['error']}")
        return response

    def infer(self, obs):
        action, _info = tuple(self._call("get_action", {"observation": obs, "options": None}))
        return action

    def reset(self):
        try:
            self._call("reset", {"options": None})
        except Exception:
            pass

    def close(self):
        self._socket.close(linger=0)
        self._context.term()


def connect(policy):
    protocol = policy["protocol"]
    if protocol == "openpi":
        return OpenPiClient(policy["url"], policy.get("apiToken"))
    if protocol == "gr00t":
        return Gr00tClient(policy["url"], policy.get("apiToken"))
    raise ValueError(f"Kepler has no client for the {protocol!r} protocol")


# The episode loop ----------------------------------------------------------------------------------

def _lookup(obs, path):
    """`agent_pos` or `pixels/top`: a key, or a path into nested dict observations."""
    value = obs
    for part in path.split("/"):
        value = value[part]
    return value


def resize_with_pad(image, height, width):
    """openpi's image_tools.resize_with_pad: keep the aspect ratio, pad with zeros, centred."""
    from PIL import Image

    array = np.asarray(image)
    if array.dtype != np.uint8:
        array = (np.clip(array, 0, 1) * 255).astype(np.uint8) if array.max() <= 1.0 else array.astype(np.uint8)
    picture = Image.fromarray(array)
    ratio = max(picture.width / width, picture.height / height)
    resized = picture.resize((int(picture.width / ratio), int(picture.height / ratio)), resample=Image.BILINEAR)
    canvas = Image.new(resized.mode, (width, height), 0)
    canvas.paste(resized, (max(0, int((width - resized.width) / 2)), max(0, int((height - resized.height) / 2))))
    return np.asarray(canvas)


def _transform(value, ops):
    """`pixels/top|resize:224|uint8|chw`: the steps a camera image takes on its way to the model."""
    out = np.asarray(value)
    for op in ops:
        if op.startswith("resize:"):
            size = int(op.split(":", 1)[1])
            out = resize_with_pad(out, size, size)
        elif op == "uint8":
            out = out.astype(np.uint8) if out.dtype == np.uint8 or out.max() > 1.0 else (np.clip(out, 0, 1) * 255).astype(np.uint8)
        elif op == "chw":
            out = np.transpose(out, (2, 0, 1))
        elif op == "float32":
            out = out.astype(np.float32)
        else:
            raise ValueError(f"unknown observation step {op!r}")
    return out


def _nest(flat):
    """`images/cam_high` → {"images": {"cam_high": ...}}, for models whose inputs are nested."""
    out = {}
    for key, value in flat.items():
        node = out
        parts = key.split("/")
        for part in parts[:-1]:
            node = node.setdefault(part, {})
        node[parts[-1]] = value
    return out


def policy_input(obs, policy):
    """The observation as the model expects it: mapped by obsMap, or passed through by name."""
    mapping = policy.get("obsMap") or {}
    if mapping:
        out = {}
        for key, spec in mapping.items():
            path, *ops = spec.split("|")
            out[key] = _transform(_lookup(obs, path), ops)
    elif isinstance(obs, dict):
        out = {key: np.asarray(value) for key, value in obs.items() if not isinstance(value, dict)}
    else:
        out = {"observation/state": np.asarray(obs, dtype=np.float32)}
    if policy.get("prompt"):
        out[policy.get("promptKey") or "prompt"] = policy["prompt"]
    return _nest(out) if policy.get("nest") else out


def actions_from(answer, policy):
    """A chunk of actions, (horizon, dim), from either protocol's answer."""
    if isinstance(answer, dict):
        key = policy.get("actionKey")
        if key:
            chunk = answer[key]
        elif "actions" in answer:
            chunk = answer["actions"]
        else:
            # GR00T answers {"action.<part>": (horizon, n), ...}; the parts are joined in order.
            parts = [np.asarray(answer[name]) for name in sorted(answer) if str(name).startswith("action")]
            if not parts:
                raise ValueError(f"the server's answer has no actions: {sorted(answer)}")
            chunk = np.concatenate([part.reshape(part.shape[0], -1) for part in parts], axis=-1)
    else:
        chunk = answer
    chunk = np.asarray(chunk, dtype=np.float32)
    return chunk.reshape(1, -1) if chunk.ndim == 1 else chunk


def succeeded(info):
    return bool(info.get("is_success") or info.get("success"))


def run(config):
    import gymnasium as gym

    env_spec = config["env"]
    if env_spec.get("package"):
        importlib.import_module(env_spec["package"].replace("-", "_"))
    env = gym.make(env_spec["id"], **(env_spec.get("kwargs") or {}))
    client = connect(config["policy"])
    replan = max(1, int(config["policy"].get("replanEvery") or 1))
    max_steps = int(env_spec.get("maxSteps") or 500)
    out = pathlib.Path(config["out"])
    out.mkdir(parents=True, exist_ok=True)
    rows_path = pathlib.Path(config["rows"])
    metadata = getattr(client, "metadata", None)
    pin = "sha256:" + hashlib.sha256(json.dumps(metadata, sort_keys=True, default=str).encode()).hexdigest()
    successes = []
    group = env_spec["id"]
    try:
        for index in range(int(config["episodes"])):
            episode = int(config.get("offset", 0)) + index
            seed = int(config["seed"]) + index
            obs, info = env.reset(seed=seed)
            client.reset()
            queue = []
            total = 0.0
            best = float("-inf")
            won = succeeded(info)
            for _ in range(max_steps):
                if not queue:
                    queue = list(actions_from(client.infer(policy_input(obs, config["policy"])), config["policy"])[:replan])
                action = queue.pop(0)
                obs, reward, terminated, truncated, info = env.step(action)
                total += float(reward)
                best = max(best, float(reward))
                won = won or succeeded(info)
                if terminated or truncated or won:
                    break
            successes.append(won)
            row = {
                "label": config["label"],
                "task_group": group,
                "task_id": 0,
                "episode": episode,
                "seed": seed,
                "success": won,
                "sum_reward": total,
                "max_reward": best if best != float("-inf") else 0.0,
                "video": None,
            }
            with rows_path.open("a") as handle:
                handle.write(json.dumps(row) + "\n")
    finally:
        client.close()
        env.close()
    n = len(successes)
    k = sum(1 for one in successes if one)
    info = {
        "per_task": [{"task_group": group, "task_id": 0, "metrics": {"successes": successes}}],
        "per_group": {group: {"pc_success": 100.0 * k / n if n else 0.0, "n_episodes": n}},
        "overall": {"n_success": k, "n_episodes": n, "pc_success": 100.0 * k / n if n else 0.0},
        "kepler": {"protocol": config["policy"]["protocol"], "server": pin},
    }
    (out / "eval_info.json").write_text(json.dumps(info, indent=2))
    return info


if __name__ == "__main__":
    result = run(json.loads(os.environ["KEPLER_POLICY_EVAL"]))
    print(json.dumps(result["overall"]))
    sys.exit(0)
