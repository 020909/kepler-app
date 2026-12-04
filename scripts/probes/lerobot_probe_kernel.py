"""K31 Task 1.0: what LeRobot 0.7.0 actually does on a free Kaggle T4.

This file is pushed as a Kaggle kernel's source by scripts/probes/lerobot-probe.mjs. It is a probe,
kept as evidence: every step is timed, every failure is recorded rather than raised, and the
report is written whatever happens, so a failed step still tells the next person why.

Two runs, the plan's two:
  1. lerobot/diffusion_pusht on PushT, 10 episodes, seed 1000 (the cheap smoke test).
  2. lerobot/smolvla_libero on LIBERO Spatial, 5 episodes per task, seed 1000 (the headline).

Everything Kepler later reads is under /kaggle/working, and artefact.json declares each file
with its size and sha256 so Kepler's collector can verify what came home.
"""

import hashlib
import json
import os
import pathlib
import platform
import re
import shutil
import subprocess
import sys
import time

LEROBOT_PIN = "0.7.0"
SEED = 1000
# Kaggle lists output files by their path under /kaggle/working, so the probe writes there directly
# and the manifest's paths are the same names the output listing gives.
OUT = pathlib.Path("/kaggle/working")
VENV = pathlib.Path("/tmp/kvenv")
OUT.mkdir(parents=True, exist_ok=True)
LOG = OUT / "log.txt"
REPORT = {"pin": LEROBOT_PIN, "seed": SEED, "steps": [], "started": time.time()}


def say(text):
    line = f"[{time.strftime('%H:%M:%S')}] {text}"
    print(line, flush=True)
    with LOG.open("a") as handle:
        handle.write(line + "\n")


def run(name, argv, env=None, timeout=None, keep=None):
    """Run one step, timed; its output goes to <name>.txt and its tail into the report."""
    say(f"step {name}: {' '.join(str(a) for a in argv)[:400]}")
    started = time.time()
    record = {"name": name, "argv": [str(a) for a in argv]}
    try:
        done = subprocess.run(
            [str(a) for a in argv],
            env={**os.environ, **(env or {})},
            capture_output=True,
            text=True,
            timeout=timeout,
            # LIBERO's first import asks whether to use a custom dataset folder; answer no.
            input="n\n",
        )
        record["code"] = done.returncode
        text = (done.stdout or "") + "\n--- stderr ---\n" + (done.stderr or "")
    except subprocess.TimeoutExpired as error:
        record["code"] = "timeout"
        text = f"timed out after {timeout} s\n{error.stdout or ''}\n{error.stderr or ''}"
    except Exception as error:  # a probe records every failure; nothing here is retried
        record["code"] = "error"
        text = repr(error)
    record["seconds"] = round(time.time() - started, 1)
    (OUT / f"{name}.txt").write_text(text if isinstance(text, str) else str(text))
    record["tail"] = text[-1500:] if isinstance(text, str) else ""
    REPORT["steps"].append(record)
    say(f"step {name}: code {record['code']} in {record['seconds']} s")
    write_report()
    return record


def write_report():
    REPORT["seconds"] = round(time.time() - REPORT["started"], 1)
    (OUT / "report.json").write_text(json.dumps(REPORT, indent=2))


def cuda_from_driver():
    """The CUDA version the driver supports, read from nvidia-smi's banner."""
    try:
        banner = subprocess.run(["nvidia-smi"], capture_output=True, text=True).stdout
    except Exception:
        return None, ""
    found = re.search(r"CUDA Version:\s*([0-9]+)\.([0-9]+)", banner)
    return ((int(found.group(1)), int(found.group(2))) if found else None), banner


# 1. The machine.
cuda, banner = cuda_from_driver()
REPORT["machine"] = {
    "python": sys.version,
    "platform": platform.platform(),
    "driver_cuda": None if cuda is None else f"{cuda[0]}.{cuda[1]}",
    "nvidia_smi": banner[:2000],
    "disk_tmp_free_gb": round(shutil.disk_usage("/tmp").free / 1e9, 1),
    "disk_working_free_gb": round(shutil.disk_usage("/kaggle/working").free / 1e9, 1),
}
write_report()

# 2. A Python 3.12 environment, whatever the image ships (LeRobot 0.7.0 needs >=3.12).
run("uv-install", [sys.executable, "-m", "pip", "install", "-q", "uv"], timeout=600)
run("venv", ["uv", "venv", "--python", "3.12", str(VENV)], timeout=900)
PY = VENV / "bin" / "python"

# 3. torch from the index the driver can run, then LeRobot with the extras both runs need.
if cuda is None:
    index = None
elif cuda >= (13, 0):
    index = None  # PyPI's default wheels
elif cuda >= (12, 8):
    index = "https://download.pytorch.org/whl/cu128"
elif cuda >= (12, 6):
    index = "https://download.pytorch.org/whl/cu126"
else:
    index = "https://download.pytorch.org/whl/cu124"
REPORT["torch_index"] = index
torch_argv = ["uv", "pip", "install", "--python", str(PY), "torch>=2.7,<2.16", "torchvision>=0.22,<0.30"]
if index is not None:
    torch_argv += ["--index-url", index]
run("torch", torch_argv, timeout=1800)
run(
    "lerobot",
    [
        "uv", "pip", "install", "--python", str(PY),
        f"lerobot[evaluation,diffusion,pusht,smolvla,libero]=={LEROBOT_PIN}",
    ],
    timeout=2400,
)
run("freeze", ["uv", "pip", "freeze", "--python", str(PY)], timeout=300)
run(
    "torch-check",
    [PY, "-c", "import torch,json;print(json.dumps({'torch':torch.__version__,'cuda':torch.version.cuda,'available':torch.cuda.is_available(),'device':torch.cuda.get_device_name(0) if torch.cuda.is_available() else None}))"],
    timeout=300,
)

# 4. EGL for MuJoCo's headless rendering (LIBERO). Installed only if the image lacks it.
egl = subprocess.run("ldconfig -p | grep -c libEGL.so", shell=True, capture_output=True, text=True).stdout.strip()
REPORT["egl_libs_before"] = egl
if egl in ("", "0"):
    run("apt-egl", ["bash", "-lc", "apt-get update -qq && apt-get install -y -qq libegl1 libgl1 libglvnd0 libosmesa6"], timeout=900)

EVAL = VENV / "bin" / "lerobot-eval"

# 5. PushT: the smoke test, exactly the plan's command.
pusht_out = OUT / "pusht-diffusion"
run(
    "eval-pusht",
    [
        EVAL,
        "--policy.path=lerobot/diffusion_pusht",
        "--env.type=pusht",
        "--eval.n_episodes=10",
        "--eval.batch_size=10",
        f"--seed={SEED}",
        "--policy.device=cuda",
        "--policy.use_amp=false",
        f"--output_dir={pusht_out}",
    ],
    timeout=3600,
)

# 6. LIBERO Spatial with SmolVLA: the headline. The env names its cameras image/image2 and the
#    policy calls them camera1/camera2, so the observations are renamed (the compat check's job later).
libero_out = OUT / "libero-smolvla"
rename = json.dumps({
    "observation.images.image": "observation.images.camera1",
    "observation.images.image2": "observation.images.camera2",
})
run(
    "eval-libero",
    [
        EVAL,
        "--policy.path=lerobot/smolvla_libero",
        "--env.type=libero",
        "--env.task=libero_spatial",
        "--eval.n_episodes=5",
        "--eval.batch_size=5",
        f"--seed={SEED}",
        "--policy.device=cuda",
        "--policy.use_amp=false",
        f"--rename_map={rename}",
        f"--output_dir={libero_out}",
    ],
    env={"MUJOCO_GL": "egl", "PYOPENGL_PLATFORM": "egl"},
    timeout=3 * 3600,
)

# 7. The layout each run left, and the manifest Kepler collects by.
def tree(root):
    return sorted(str(p.relative_to(OUT)) for p in root.rglob("*") if p.is_file())

REPORT["layout"] = {"pusht": tree(pusht_out) if pusht_out.exists() else [], "libero": tree(libero_out) if libero_out.exists() else []}
write_report()

entries = []
for path in sorted(OUT.rglob("*")):
    if not path.is_file() or path.name == "artefact.json":
        continue
    data = path.read_bytes()
    entries.append({
        "path": str(path.relative_to(OUT)),
        "bytes": len(data),
        "digest": "sha256:" + hashlib.sha256(data).hexdigest(),
    })
(OUT / "artefact.json").write_text(json.dumps({"version": 1, "run": "k31-lerobot-probe", "layout": "kepler-probe", "entries": entries}, indent=2))
say(f"done: {len(entries)} files declared")
