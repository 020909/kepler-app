"""K31: Kepler's served-model path against a real openpi server, on a free Kaggle T4.

Pushed by `PROBE=openpi scripts/probes/lerobot-probe.mjs --go <out>`. Every step is timed and
logged and the report is written whatever happens, so a failed step still says why.

  1. openpi from GitHub, its own environment (`uv sync`), and its policy server for pi0 on the
     ALOHA simulation: `scripts/serve_policy.py --env ALOHA_SIM` (checkpoint gs://openpi-assets,
     public), on port 8000.
  2. A separate light environment for Kepler's driver: gym-aloha, msgpack, websockets, pillow.
  3. Kepler's driver (sim/kepler_policy_eval.py, inlined below) runs 10 episodes of
     gym_aloha/AlohaTransferCube-v0 against the server, shaping the camera image exactly as
     openpi's own ALOHA example does (resize with pad to 224, uint8, channels first).

Outputs in /kaggle/working with artefact.json.
"""

import hashlib
import json
import os
import pathlib
import shutil
import socket
import subprocess
import sys
import time

OUT = pathlib.Path("/kaggle/working")
OUT.mkdir(parents=True, exist_ok=True)
LOG = OUT / "log.txt"
REPORT = {"steps": [], "started": time.time()}
OPENPI = pathlib.Path("/tmp/openpi")
KVENV = pathlib.Path("/tmp/kvenv")
DRIVER = __KEPLER_POLICY_EVAL__


def say(text):
    line = f"[{time.strftime('%H:%M:%S')}] {text}"
    print(line, flush=True)
    with LOG.open("a") as handle:
        handle.write(line + "\n")


def save():
    REPORT["seconds"] = round(time.time() - REPORT["started"], 1)
    (OUT / "report.json").write_text(json.dumps(REPORT, indent=2))


def run(name, argv, cwd=None, env=None, timeout=None):
    say(f"step {name}: {' '.join(str(a) for a in argv)[:300]}")
    started = time.time()
    record = {"name": name}
    try:
        done = subprocess.run([str(a) for a in argv], cwd=cwd, env={**os.environ, **(env or {})}, capture_output=True, text=True, timeout=timeout)
        record["code"] = done.returncode
        text = (done.stdout or "") + "\n--- stderr ---\n" + (done.stderr or "")
    except subprocess.TimeoutExpired as error:
        record["code"] = "timeout"
        text = f"timed out after {timeout} s\n{error.stdout or ''}\n{error.stderr or ''}"
    except Exception as error:
        record["code"] = "error"
        text = repr(error)
    record["seconds"] = round(time.time() - started, 1)
    (OUT / f"{name}.txt").write_text(text if isinstance(text, str) else str(text))
    record["tail"] = (text if isinstance(text, str) else "")[-1200:]
    REPORT["steps"].append(record)
    say(f"step {name}: code {record['code']} in {record['seconds']} s")
    save()
    return record["code"] == 0


def port_open(port):
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=2):
            return True
    except OSError:
        return False


def manifest():
    entries = []
    for path in sorted(OUT.rglob("*")):
        if path.is_file() and path.name != "artefact.json":
            data = path.read_bytes()
            entries.append({"path": str(path.relative_to(OUT)), "bytes": len(data), "digest": "sha256:" + hashlib.sha256(data).hexdigest()})
    (OUT / "artefact.json").write_text(json.dumps({"version": 1, "run": "k31-openpi-probe", "layout": "kepler-probe", "entries": entries}, indent=2))


def main():
    REPORT["machine"] = {"python": sys.version, "disk_tmp_free_gb": round(shutil.disk_usage("/tmp").free / 1e9, 1)}
    run("nvidia-smi", ["nvidia-smi"], timeout=60)
    if not run("uv-install", [sys.executable, "-m", "pip", "install", "-q", "uv"], timeout=600):
        return
    if not run("clone", ["git", "clone", "--depth", "1", "https://github.com/Physical-Intelligence/openpi.git", OPENPI], timeout=600):
        return
    if not run("openpi-sync", ["uv", "sync"], cwd=OPENPI, env={"GIT_LFS_SKIP_SMUDGE": "1"}, timeout=3000):
        return
    server_log = (OUT / "server.txt").open("w")
    say("starting the openpi server: pi0 on ALOHA_SIM")
    started = time.time()
    server = subprocess.Popen(
        ["uv", "run", "scripts/serve_policy.py", "--env", "ALOHA_SIM"],
        cwd=OPENPI,
        stdout=server_log,
        stderr=subprocess.STDOUT,
        env={**os.environ, "OPENPI_DATA_HOME": "/tmp/openpi-data", "XLA_PYTHON_CLIENT_MEM_FRACTION": "0.9"},
    )
    try:
        ok = run("kepler-venv", ["uv", "venv", "--python", "3.11", KVENV], timeout=900) and run(
            "kepler-deps",
            ["uv", "pip", "install", "--python", KVENV / "bin" / "python", "numpy", "msgpack", "msgpack-numpy", "websockets", "pyzmq", "gymnasium", "gym-aloha", "pillow"],
            timeout=1800,
        )
        if not ok:
            return
        (OUT / "kepler_policy_eval.py").write_text(DRIVER)
        deadline = time.time() + 45 * 60
        while not port_open(8000) and time.time() < deadline and server.poll() is None:
            time.sleep(10)
        REPORT["server_ready_seconds"] = round(time.time() - started, 1) if port_open(8000) else None
        REPORT["server_exit"] = server.poll()
        save()
        if not port_open(8000):
            say("the openpi server never opened port 8000; see server.txt")
            return
        config = {
            "label": "a",
            "env": {"package": "gym_aloha", "id": "gym_aloha/AlohaTransferCube-v0", "kwargs": {"obs_type": "pixels_agent_pos"}, "maxSteps": 400},
            "policy": {
                "protocol": "openpi",
                "url": "ws://127.0.0.1:8000",
                "obsMap": {"state": "agent_pos", "images/cam_high": "pixels/top|resize:224|uint8|chw"},
                "nest": True,
                "replanEvery": 10,
            },
            "episodes": 10,
            "seed": 0,
            "out": str(OUT / "eval"),
            "rows": str(OUT / "rows.jsonl"),
        }
        (OUT / "eval-config.json").write_text(json.dumps(config, indent=2))
        run("kepler-eval", [KVENV / "bin" / "python", OUT / "kepler_policy_eval.py"], env={"KEPLER_POLICY_EVAL": json.dumps(config), "MUJOCO_GL": "egl", "PYOPENGL_PLATFORM": "egl"}, timeout=3600)
    finally:
        server.terminate()
        try:
            server.wait(timeout=30)
        except Exception:
            server.kill()
        server_log.close()
        save()
        manifest()
        say("done")


main()
