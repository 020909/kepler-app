"""Write the training-log fixtures Kepler's reader is tested against, with the real libraries.

    python scripts/fixtures/make-training-log-fixtures.py fixtures/training-logs   (tensorboardX, wandb)

tensorboard/   events.out.tfevents.* from tensorboardX: train/loss and train/lr every 100 steps,
               the way rsl_rl, robomimic and ManiSkill log
wandb/         an offline W&B run (WANDB_MODE=offline, no account), logged with step=, the way
               LeRobot's trainer logs: train/loss, train/grad_norm, train/lr every 100 steps
expected.json  the values written, for exact comparison
"""
import json
import math
import os
import shutil
import sys
from pathlib import Path

out = Path(sys.argv[1]).resolve()
shutil.rmtree(out, ignore_errors=True)
out.mkdir(parents=True)
steps = list(range(0, 5001, 100))
loss = [round(0.5 * math.exp(-s / 1500) + 0.01, 6) for s in steps]
lr = [1e-4 * (1 - s / 10000) for s in steps]

from tensorboardX import SummaryWriter

writer = SummaryWriter(logdir=str(out / "tensorboard"), filename_suffix="")
for s, l, r in zip(steps, loss, lr):
    writer.add_scalar("train/loss", l, s)
    writer.add_scalar("train/lr", r, s)
writer.close()
# tensorboardX names the file after the host; a fixture carries no machine's name.
for event in (out / "tensorboard").iterdir():
    event.rename(event.with_name("events.out.tfevents.1796464830.fixture-host"))

os.environ["WANDB_MODE"] = "offline"
os.environ["WANDB_SILENT"] = "true"
import wandb

run = wandb.init(
    project="kepler-fixture",
    dir=str(out),
    config={"policy": "diffusion"},
    settings=wandb.Settings(x_disable_meta=True, x_disable_stats=True, disable_git=True, save_code=False, host="fixture-host", username="fixture", program="train.py"),
)
for s, l in zip(steps, loss):
    wandb.log({"train/loss": l, "train/grad_norm": 1.0 + s / 1000, "train/lr": 1e-4}, step=s)
run.finish()

# Keep only the run's records: logs and requirements describe the machine that wrote them.
for link in [p for p in out.rglob("*") if p.is_symlink()]:
    link.unlink()
for path in list(out.rglob("*")):
    if path.is_file() and not path.name.endswith(".wandb") and "tensorboard" not in path.parts:
        path.unlink()
(out / "expected.json").write_text(json.dumps({"steps": steps, "loss": loss}))
for path in sorted(out.rglob("*")):
    if path.is_file():
        print(path.relative_to(out), path.stat().st_size)
