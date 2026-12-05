"""Turn the openpi probe's Kaggle output into a Kepler example a person can open.

    python3 scripts/make-openpi-example.py <probe-output>/kaggle examples/model-tests/pi0-openpi-aloha-transfer

The probe (scripts/probes/openpi_probe_kernel.py) ran openpi's own policy server for pi0 on ALOHA sim
(gs://openpi-assets/checkpoints/pi0_aloha_sim) on a free Kaggle T4 and drove it with Kepler's served-model
client (sim/kepler_policy_eval.py) on gym_aloha/AlohaTransferCube-v0. Nothing is changed: the rows and
LeRobot-shaped counts are the driver's own; this writes the receipt and record around them and keeps
every original file under source/.
"""
import json
import shutil
import sys
from pathlib import Path

src = Path(sys.argv[1])
out = Path(sys.argv[2])
shutil.rmtree(out, ignore_errors=True)
(out / "runs" / "a" / "round-0").mkdir(parents=True)
(out / "source").mkdir()

rows = [json.loads(line) for line in (src / "rows.jsonl").read_text().splitlines() if line.strip()]
report = json.loads((src / "report.json").read_text())
config = json.loads((src / "eval-config.json").read_text())
model = "served:openpi:ws://127.0.0.1:8000"
benchmark = "gym:gym_aloha/AlohaTransferCube-v0"
run_id = "openpi-probe-20261205"

(out / "run.json").write_text(json.dumps({
    "run": run_id,
    "status": "done",
    "config": {
        "pin": "0.7.0",
        "seed": config["seed"],
        "episodesPerTask": config["episodes"],
        "benchmark": {"id": benchmark},
        "models": [{"label": "a", "id": model, "revision": "served", "name": "pi0 (openpi, ALOHA sim checkpoint)"}],
    },
    "stop": None,
    "source": {
        "kind": "openpi-probe",
        "server": "openpi scripts/serve_policy.py --env ALOHA_SIM (checkpoint gs://openpi-assets/checkpoints/pi0_aloha_sim)",
        "policy": config["policy"],
        "env": config["env"],
        "steps": [{"name": step["name"], "code": step["code"], "seconds": step["seconds"]} for step in report["steps"]],
        "serverReadySeconds": report.get("server_ready_seconds"),
    },
}, indent=2) + "\n")
(out / "kepler_episodes.json").write_text(json.dumps({"version": 1, "run": run_id, "rows": rows}, indent=2) + "\n")
shutil.copy(src / "eval" / "eval_info.json", out / "runs" / "a" / "round-0" / "eval_info.json")
for name in ["report.json", "eval-config.json", "server.txt", "kepler-eval.txt", "kepler-deps.txt", "nvidia-smi.txt", "openpi-sync.txt", "kepler_policy_eval.py", "artefact.json", "log.txt"]:
    if (src / name).exists():
        shutil.copy(src / name, out / "source" / name)

wins = sum(1 for row in rows if row["success"])
(out / "record.json").write_text(json.dumps({
    "id": run_id,
    "request": {
        "modelId": model,
        "revision": None,
        "benchmark": benchmark,
        "episodes": len(rows),
        "seed": config["seed"],
        "runner": "kaggle",
        "policyConfig": {
            "protocol": "openpi",
            "obsMap": config["policy"]["obsMap"],
            "nest": config["policy"]["nest"],
            "replanEvery": config["policy"]["replanEvery"],
        },
    },
    "compareWith": None,
    "state": "done",
    "startedAt": "2026-12-05T10:44:00.000Z",
    "finishedAt": "2026-12-05T11:06:41.000Z",
    "line": f"Real openpi server · {wins} of {len(rows)}",
    "sentence": f"pi0 served by openpi's own policy server on a Kaggle T4, driven by Kepler's served-model client on gym-aloha TransferCube: {wins} of {len(rows)} episodes succeeded. No published number exists for this setup, so it is unverified.",
    "verified": False,
    "revisions": ["served"],
    "kaggle": None,
    "folder": None,
}, indent=2) + "\n")
(out / "EXAMPLE.md").write_text(f"""# pi0 through a real openpi server

A real run on a free Kaggle T4 on 2026-12-05: openpi's own policy server (`scripts/serve_policy.py --env ALOHA_SIM`,
checkpoint `gs://openpi-assets/checkpoints/pi0_aloha_sim`) served pi0 over its WebSocket, and Kepler's served-model
client (`sim/kepler_policy_eval.py`) ran {len(rows)} episodes of `gym_aloha/AlohaTransferCube-v0` against it, shaping
the camera as openpi's ALOHA example does (resize with pad to 224, uint8, channels first) and re-planning every
{config['policy']['replanEvery']} steps. {wins} of {len(rows)} succeeded; most failures grasped the cube (reward 2 of 4).

It is unverified: openpi publishes no success rate for this exact setup, so the number is what this run measured,
not a match to a reference. The server came up in {report.get('server_ready_seconds')} s; the eval took
{next(step['seconds'] for step in report['steps'] if step['name'] == 'kepler-eval')} s. Every original file is in `source/`.
Made with `scripts/make-openpi-example.py`.
""")
print("wrote", out, wins, "of", len(rows))
