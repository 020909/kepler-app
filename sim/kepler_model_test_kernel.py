"""A Kepler model test, as a Kaggle job (K31 Task 1.3).

Kepler fills the four marked values and pushes this file as the kernel's source:
  CONFIG  the request: models (id, Hub commit, camera renames), benchmark, episodes, seed, rounds
  DRIVER  sim/kepler_lerobot_eval.py, the driver around LeRobot's evaluator
  SEQ     sim/kepler_seq.py, the sequential stop (the same rule as Kepler's Rust sidecar)
  AUDIT   sim/kepler_audit_pusht.py, PushT's simulator audit (logs under audit/<label>/)

What it leaves in the output folder, which is everything Kepler reads:
  episodes.jsonl / kepler_episodes.json   one row per episode: model, task, seed, success, video
  runs/<label>/round-<n>/eval_info.json   LeRobot's own result for each round, untouched
  runs/<label>/round-<n>/videos/*.mp4     failures and a few successes; the rest are deleted
  run.json                                the receipt: versions, lock, GPU, commands, timings, stop
  lock.txt                                `uv pip freeze` of the environment that ran
  artefact.json                           every file above with its size and sha256

It never raises out: a failed step is recorded in run.json with the tail of its output and the job
still writes its receipt and manifest, so Kepler can say why it failed instead of "error".

For a test without a GPU: KEPLER_OUT, KEPLER_SKIP_INSTALL=1 and KEPLER_PYTHON run it against any
Python that can import `lerobot` (Kepler's tests use a stand-in with the same call shape).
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

CONFIG = json.loads(__KEPLER_CONFIG__)
DRIVER = __KEPLER_DRIVER__
SEQ = __KEPLER_SEQ__
AUDIT = __KEPLER_AUDIT__
# K31: the served-policy driver: any gymnasium simulator against a model served over openpi or GR00T.
POLICY_EVAL = __KEPLER_POLICY_EVAL__
SITECUSTOMIZE = '''import os
if os.environ.get("KEPLER_AUDIT_DIR"):
    try:
        import kepler_audit_pusht
        kepler_audit_pusht.install(os.environ["KEPLER_AUDIT_DIR"])
    except Exception as error:  # the audit is evidence, never a reason for a worker to fail
        print(f"kepler audit not installed: {error!r}", flush=True)
'''

OUT = pathlib.Path(os.environ.get("KEPLER_OUT", "/kaggle/working"))
WORK = pathlib.Path(os.environ.get("KEPLER_WORK", "/tmp/kepler"))
# K31: checkpoints shipped with the job, one folder per model label (the runner puts them here).
MODELS = pathlib.Path(os.environ.get("KEPLER_MODELS", str(WORK / "models")))
VENV = WORK / "venv"
OUT.mkdir(parents=True, exist_ok=True)
WORK.mkdir(parents=True, exist_ok=True)
ROWS = OUT / "episodes.jsonl"
RECEIPT = {
    "version": 1,
    "run": CONFIG["runId"],
    "config": None,
    "status": "running",
    "steps": [],
    "rounds": [],
    "stop": None,
    "started": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
}


def say(text):
    print(f"[kepler {time.strftime('%H:%M:%S')}] {text}", flush=True)


def save_receipt():
    """The receipt as it may leave the machine: the config redacted on the way out.

    Redaction happens here rather than when the receipt is started because a fine-tune appends its
    checkpoint to CONFIG["models"] after the job begins, and a snapshot taken at the start lost it:
    the receipt then named one model where the job had tested two.
    """
    payload = dict(RECEIPT)
    payload["config"] = redacted(RECEIPT.get("config") or {})
    (OUT / "run.json").write_text(json.dumps(payload, indent=2))


def step(name, argv, env=None, timeout=None):
    """One timed command; its whole output goes to logs/<name>.txt and its tail into the receipt."""
    say(f"{name}: start")
    started = time.time()
    entry = {"name": name, "argv": [str(a) for a in argv]}
    try:
        done = subprocess.run(
            [str(a) for a in argv],
            env={**os.environ, **(env or {})},
            capture_output=True,
            text=True,
            timeout=timeout,
            input="n\n",  # LIBERO's first import asks about a custom dataset folder
        )
        entry["code"] = done.returncode
        text = (done.stdout or "") + "\n--- stderr ---\n" + (done.stderr or "")
    except subprocess.TimeoutExpired:
        entry["code"] = "timeout"
        text = f"timed out after {timeout} s"
    except Exception as error:  # recorded, never raised: the receipt must still be written
        entry["code"] = "error"
        text = repr(error)
    entry["seconds"] = round(time.time() - started, 1)
    logs = OUT / "logs"
    logs.mkdir(exist_ok=True)
    (logs / f"{name}.txt").write_text(text)
    entry["tail"] = text[-2000:]
    RECEIPT["steps"].append(entry)
    say(f"{name}: code {entry['code']} in {entry['seconds']} s")
    save_receipt()
    return entry["code"] == 0


def machine():
    banner = ""
    try:
        banner = subprocess.run(["nvidia-smi"], capture_output=True, text=True).stdout
    except Exception:
        banner = ""
    found = re.search(r"CUDA Version:\s*([0-9]+)\.([0-9]+)", banner)
    gpu = re.search(r"\|\s+\d+\s+([^|]*?)\s{2,}", banner)
    return {
        "python": sys.version.split()[0],
        "platform": platform.platform(),
        "driver_cuda": None if found is None else f"{found.group(1)}.{found.group(2)}",
        "gpu": None if gpu is None else gpu.group(1).strip(),
        "kaggle_image": os.environ.get("KAGGLE_DOCKER_IMAGE") or os.environ.get("KAGGLE_CONTAINER_NAME"),
    }


def torch_index(driver_cuda):
    if driver_cuda is None:
        return None
    major, minor = (int(part) for part in driver_cuda.split("."))
    if (major, minor) >= (13, 0):
        return None
    if (major, minor) >= (12, 8):
        return "https://download.pytorch.org/whl/cu128"
    if (major, minor) >= (12, 6):
        return "https://download.pytorch.org/whl/cu126"
    return "https://download.pytorch.org/whl/cu124"


def served_only():
    """Every model is served by its team, so the job needs no torch and no LeRobot."""
    return all(model.get("served") for model in CONFIG["models"])


def install():
    """A Python 3.12 environment with the pinned LeRobot and the extras this test needs."""
    if os.environ.get("KEPLER_SKIP_INSTALL") == "1":
        return os.environ.get("KEPLER_PYTHON", sys.executable)
    if not step("uv", [sys.executable, "-m", "pip", "install", "-q", "uv"], timeout=600):
        return None
    if not step("venv", ["uv", "venv", "--python", CONFIG["python"], VENV], timeout=900):
        return None
    python = VENV / "bin" / "python"
    if served_only():
        # K31: the model runs on the team's server; here only the simulator and the wire are needed.
        gym = CONFIG["benchmark"].get("gym") or {}
        packages = ["numpy", "msgpack", "msgpack-numpy", "websockets", "pyzmq", "gymnasium", "pillow"]
        if gym.get("package") and gym["package"] != "gymnasium":
            packages.append(gym["package"])
        if not step("policy-deps", ["uv", "pip", "install", "--python", python, *packages], timeout=1800):
            return None
        lock = subprocess.run(["uv", "pip", "freeze", "--python", str(python)], capture_output=True, text=True).stdout
        (OUT / "lock.txt").write_text(lock)
        RECEIPT["lock_sha256"] = hashlib.sha256(lock.encode()).hexdigest()
        return str(python)
    torch = ["uv", "pip", "install", "--python", python, "torch>=2.7,<2.16", "torchvision>=0.22,<0.30"]
    index = torch_index(RECEIPT["machine"]["driver_cuda"])
    if index is not None:
        torch += ["--index-url", index]
    if not step("torch", torch, timeout=1800):
        return None
    extras = ",".join(CONFIG["extras"])
    if not step("lerobot", ["uv", "pip", "install", "--python", python, f"lerobot[{extras}]=={CONFIG['pin']}"], timeout=2400):
        return None
    lock = subprocess.run(["uv", "pip", "freeze", "--python", str(python)], capture_output=True, text=True).stdout
    (OUT / "lock.txt").write_text(lock)
    RECEIPT["lock_sha256"] = hashlib.sha256(lock.encode()).hexdigest()
    if CONFIG["benchmark"]["needsEgl"]:
        egl = subprocess.run("ldconfig -p | grep -c libEGL.so", shell=True, capture_output=True, text=True).stdout.strip()
        if egl in ("", "0"):
            step("egl", ["bash", "-lc", "apt-get update -qq && apt-get install -y -qq libegl1 libgl1 libglvnd0"], timeout=900)
    return str(python)


def read_rows():
    if not ROWS.exists():
        return []
    return [json.loads(line) for line in ROWS.read_text().splitlines() if line.strip()]


def key(row):
    return (row["task_group"], row["task_id"], row["seed"])


def paired_counts(rows, first, second):
    """Wins for the second model (it solved what the first did not), losses, and ties."""
    by_label = {}
    for row in rows:
        by_label.setdefault(row["label"], {})[key(row)] = bool(row["success"])
    a = by_label.get(first, {})
    b = by_label.get(second, {})
    wins = losses = ties = 0
    for episode in sorted(set(a) & set(b), key=lambda k: (str(k[0]), k[1] if k[1] is not None else -1, k[2])):
        if b[episode] and not a[episode]:
            wins += 1
        elif a[episode] and not b[episode]:
            losses += 1
        else:
            ties += 1
    return wins, losses, ties


DEVICE = {"name": "cuda"}


def pick_device(python):
    """`cuda` on Kaggle; on a local machine, whatever torch there can use: CUDA, Apple's MPS, or the CPU."""
    if CONFIG.get("device", "cuda") != "auto":
        return CONFIG.get("device", "cuda")
    probe = "import torch; print('cuda' if torch.cuda.is_available() else 'mps' if torch.backends.mps.is_available() else 'cpu')"
    try:
        found = subprocess.run([python, "-c", probe], capture_output=True, text=True, timeout=300).stdout.strip()
    except Exception:
        found = ""
    return found if found in ("cuda", "mps", "cpu") else "cpu"


def redacted(config):
    """The request as the receipt may keep it: every policy token replaced.

    run.json is downloaded to the person's machine and attached to reports, so a credential that
    went into a job is not one the job may write back out. The job itself keeps the real value in
    CONFIG and only this copy is redacted.
    """
    safe = json.loads(json.dumps(config))
    for model in safe.get("models") or []:
        served = model.get("served")
        if isinstance(served, dict) and served.get("apiToken"):
            served["apiToken"] = "redacted"
    return safe


def evaluate_served(python, model, done, count):
    """One round of a served model on a gymnasium simulator, through kepler_policy_eval.py."""
    gym = CONFIG["benchmark"].get("gym")
    if not gym or not gym.get("id"):
        RECEIPT["reason"] = f"{model['label']} is served, and this benchmark names no gymnasium simulator"
        return False
    folder = OUT / "runs" / model["label"] / f"round-{done // CONFIG['roundSize']}"
    served = model["served"]
    config = {
        "label": model["label"],
        "env": {"package": gym["package"], "id": gym["id"], "maxSteps": gym.get("maxSteps", 500)},
        # Every field the driver can send, including the token an authenticated server asks for.
        # The token used to be missing from this list, so a server behind auth answered 401 to a
        # test that had been given the right token and nothing said why.
        "policy": {key: served[key] for key in ("protocol", "url", "obsMap", "prompt", "replanEvery", "actionKey", "nest", "apiToken") if served.get(key) is not None},
        "episodes": count,
        "seed": CONFIG["seed"] + done,
        "offset": done,
        "out": str(folder),
        "rows": str(ROWS),
    }
    return step(
        f"eval-{model['label']}-{done}",
        [python, WORK / "kepler_policy_eval.py"],
        env={"KEPLER_POLICY_EVAL": json.dumps(config)},
        timeout=4 * 3600,
    )


def evaluate(python, model, done, count):
    if model.get("served"):
        return evaluate_served(python, model, done, count)
    benchmark = CONFIG["benchmark"]
    folder = OUT / "runs" / model["label"] / f"round-{done // CONFIG['roundSize']}"
    argv = [
        python,
        WORK / "kepler_lerobot_eval.py",
        f"--policy.path={MODELS / model['label'] if model.get('local') else model['id']}",
        f"--env.type={benchmark['envType']}",
        f"--eval.n_episodes={count}",
        f"--eval.batch_size={min(count, 10)}",
        f"--seed={CONFIG['seed'] + done}",
        f"--policy.device={DEVICE['name']}",
        "--policy.use_amp=false",
        f"--output_dir={folder}",
    ]
    pinned = bool(model.get("revision")) and not model.get("local")
    if pinned:
        argv.insert(3, f"--policy.pretrained_revision={model['revision']}")
    if benchmark["envTask"]:
        argv.insert(5 if pinned else 4, f"--env.task={benchmark['envTask']}")
    if benchmark.get("hubPath"):
        # K31: a lab's own simulator from EnvHub, pinned to a commit; the person consented to its code.
        argv += [f"--env.hub_path={benchmark['hubPath']}", "--trust_remote_code=true"]
    if model["renameMap"]:
        argv.append(f"--rename_map={json.dumps(model['renameMap'])}")
    env = {"KEPLER_ROWS": str(ROWS), "KEPLER_LABEL": model["label"], "KEPLER_EPISODE_OFFSET": str(done)}
    if benchmark["needsEgl"]:
        env.update({"MUJOCO_GL": "egl", "PYOPENGL_PLATFORM": "egl"})
    if benchmark["envType"] == "pusht":
        env["KEPLER_AUDIT_DIR"] = str(OUT / "audit" / model["label"])
        env["PYTHONPATH"] = os.pathsep.join(part for part in (str(WORK), os.environ.get("PYTHONPATH", "")) if part)
    return step(f"eval-{model['label']}-{done}", argv, env=env, timeout=4 * 3600)


def prune_videos(rows):
    """Keep every failure on video and the first few successes per model; delete the rest."""
    kept_successes = {}
    for row in rows:
        video = row.get("video")
        if not video:
            continue
        path = pathlib.Path(video)
        keep = not row["success"] or kept_successes.get(row["label"], 0) < CONFIG["keepSuccessVideos"]
        if keep and row["success"]:
            kept_successes[row["label"]] = kept_successes.get(row["label"], 0) + 1
        if keep and path.exists():
            row["video"] = str(path.relative_to(OUT)) if path.is_relative_to(OUT) else None
        else:
            if path.exists():
                path.unlink()
            row["video"] = None
    return rows


def parse_training(text):
    """`step:2K smpl:... loss:0.123 ...` lines from lerobot-train, as [{step, loss}]."""
    points = []
    for line in text.splitlines():
        found_step = re.search(r"step:([0-9.]+)([KMB]?)", line)
        found_loss = re.search(r"loss:([0-9.]+)", line)
        if found_step and found_loss:
            scale = {"": 1, "K": 1e3, "M": 1e6, "B": 1e9}[found_step.group(2)]
            points.append({"step": int(float(found_step.group(1)) * scale), "loss": float(found_loss.group(1))})
    return points


FINETUNE_SWEEP = []


def finetune(python):
    """Fine-tune the base model on the demonstrations with LeRobot's own trainer; the checkpoint path, or None."""
    train = CONFIG["train"]
    base = CONFIG["models"][0]
    out = WORK / "train"
    argv = [
        python, "-m", "lerobot.scripts.lerobot_train",
        f"--policy.path={base['id']}",
        f"--dataset.repo_id={train['dataset']}",
        f"--steps={train['steps']}",
        f"--batch_size={train['batchSize']}",
        f"--save_freq={train.get('checkpointsEvery') or train['steps']}",
        f"--log_freq={max(1, train['steps'] // 50)}",
        f"--policy.device={DEVICE['name']}",
        "--policy.push_to_hub=false",
        f"--output_dir={out}",
        f"--seed={CONFIG['seed']}",
    ]
    if base.get("revision"):
        argv.insert(4, f"--policy.pretrained_revision={base['revision']}")
    if train.get("episodes"):
        argv.append(f"--dataset.episodes=[{', '.join(str(e) for e in train['episodes'])}]")
    ok = step("train", argv, timeout=10 * 3600)
    log = (OUT / "logs" / "train.txt").read_text() if (OUT / "logs" / "train.txt").exists() else ""
    RECEIPT["training"] = {"dataset": train["dataset"], "episodes": train.get("episodes"), "steps": train["steps"], "curve": parse_training(log)}
    checkpoint = out / "checkpoints" / "last" / "pretrained_model"
    if not ok or not checkpoint.exists():
        return None
    # Launch, moment 3: every saved checkpoint before the last, oldest first, to be tested as its own
    # model on the same starts (labels s<step>); the last stays label b.
    sweep = []
    if train.get("checkpointsEvery"):
        for folder in sorted((out / "checkpoints").iterdir(), key=lambda p: int(p.name) if p.name.isdigit() else -1):
            if folder.name.isdigit() and int(folder.name) < train["steps"] and (folder / "pretrained_model").exists():
                sweep.append({"step": int(folder.name), "path": str(folder / "pretrained_model")})
    RECEIPT["training"]["sweep"] = [entry["step"] for entry in sweep]
    FINETUNE_SWEEP.extend(sweep)
    # The trained policy's own config, kept with the run so the result names what was tested.
    keep = OUT / "checkpoint"
    keep.mkdir(exist_ok=True)
    for name in ("config.json", "train_config.json"):
        if (checkpoint / name).exists():
            shutil.copy(checkpoint / name, keep / name)
    return str(checkpoint)


def manifest():
    entries = []
    for path in sorted(OUT.rglob("*")):
        if not path.is_file() or path.name == "artefact.json":
            continue
        data = path.read_bytes()
        entries.append({"path": str(path.relative_to(OUT)), "bytes": len(data), "digest": "sha256:" + hashlib.sha256(data).hexdigest()})
    (OUT / "artefact.json").write_text(json.dumps({"version": 1, "run": CONFIG["runId"], "layout": "kepler-model-test", "entries": entries}, indent=2))


def main():
    RECEIPT["config"] = CONFIG
    RECEIPT["machine"] = machine()
    save_receipt()
    (WORK / "kepler_lerobot_eval.py").write_text(DRIVER)
    (WORK / "kepler_seq.py").write_text(SEQ)
    (WORK / "kepler_audit_pusht.py").write_text(AUDIT)
    # LeRobot 0.7.0 steps PushT in worker processes (use_async_envs=True), which a patch made in the
    # driver never reaches. sitecustomize runs at every interpreter's start, workers included, so the
    # audit is installed wherever a PushTEnv is made (found by the first real run, 5 Dec 2026).
    (WORK / "sitecustomize.py").write_text(SITECUSTOMIZE)
    (WORK / "kepler_policy_eval.py").write_text(POLICY_EVAL)
    sys.path.insert(0, str(WORK))
    import kepler_seq

    python = install()
    if python is None:
        RECEIPT["status"] = "failed"
        RECEIPT["reason"] = f"setup failed at {RECEIPT['steps'][-1]['name']}"
    else:
        DEVICE["name"] = pick_device(python)
        RECEIPT["device"] = DEVICE["name"]
        if CONFIG.get("train"):
            checkpoint = finetune(python)
            if checkpoint is None:
                RECEIPT["status"] = "failed"
                RECEIPT["reason"] = "fine-tuning failed; its log is logs/train.txt"
                save_receipt()
                manifest()
                say("failed: fine-tuning")
                return
            base = CONFIG["models"][0]
            for entry in FINETUNE_SWEEP:
                CONFIG["models"].append({"label": f"s{entry['step']}", "id": entry["path"], "revision": None, "renameMap": base["renameMap"], "name": f"{base['id']} step {entry['step']}"})
            CONFIG["models"].append({"label": "b", "id": checkpoint, "revision": None, "renameMap": base["renameMap"], "name": f"{base['id']} fine-tuned"})
        models = CONFIG["models"]
        budget = CONFIG["episodesPerTask"]
        done = 0
        failed = False
        # A served model is asked over the wire and stepped in a simulator; a request that named
        # no simulator cannot be run at all, so it is refused here by name rather than raised as
        # a missing key inside the first round. It is a failed run, not an early exit, so the
        # episodes file and the manifest are still written.
        if any(model.get("served") and not (CONFIG["benchmark"].get("gym") or {}).get("id") for model in models):
            failed = True
            RECEIPT["reason"] = "a served model runs on a gymnasium simulator, and this benchmark names none"
            say("failed: a served model has no gymnasium simulator")
        while done < budget and not failed:
            count = min(CONFIG["roundSize"], budget - done)
            for model in models:
                if not evaluate(python, model, done, count):
                    failed = True
                    RECEIPT["reason"] = f"{model['id']} failed in round {done // CONFIG['roundSize']}"
                    break
            if failed:
                break
            done += count
            reading = None
            if len(models) == 2 and CONFIG.get("confidence"):
                wins, losses, ties = paired_counts(read_rows(), models[0]["label"], models[1]["label"])
                reading = {**kepler_seq.read(wins, losses, CONFIG["confidence"]), "ties": ties, "episodesPerTask": done}
            RECEIPT["rounds"].append({"episodesPerTask": done, "reading": reading})
            save_receipt()
            if reading is not None and reading["decided"] and done < budget:
                RECEIPT["stop"] = {"episodesPerTask": done, "budget": budget, "side": reading["side"]}
                say(f"stopped early after {done} episodes per task: {reading['side']}")
                break
        RECEIPT["status"] = "failed" if failed else "done"
        RECEIPT["episodesPerTask"] = done

    rows = prune_videos(read_rows())
    (OUT / "kepler_episodes.json").write_text(json.dumps({"version": 1, "run": CONFIG["runId"], "rows": rows}, indent=2))
    RECEIPT["finished"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    RECEIPT["episodes"] = len(rows)
    save_receipt()
    shutil.rmtree(OUT / "__pycache__", ignore_errors=True)
    manifest()
    say(f"{RECEIPT['status']}: {len(rows)} episodes")


main()
