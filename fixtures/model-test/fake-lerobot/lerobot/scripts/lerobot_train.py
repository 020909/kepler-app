"""The shape of LeRobot 0.7.0's trainer: logs `step:… loss:…` lines and writes checkpoints/last/pretrained_model."""
import json
import sys
from pathlib import Path


def _arg(name, default):
    for value in sys.argv[1:]:
        if value.startswith(f"--{name}="):
            return value.split("=", 1)[1]
    return default


def main():
    out = Path(_arg("output_dir", "train"))
    steps = int(_arg("steps", "100"))
    for step in range(steps // 5, steps + 1, steps // 5):
        print(f"INFO step:{step if step < 1000 else str(step // 1000) + 'K'} smpl:{step * 8} ep:1 epch:0.10 loss:{1.0 / (1 + step / 100):.3f} grdn:1.0", flush=True)
    checkpoint = out / "checkpoints" / "last" / "pretrained_model"
    checkpoint.mkdir(parents=True, exist_ok=True)
    (checkpoint / "config.json").write_text(json.dumps({"type": "smolvla", "base": _arg("policy.path", "")}))
    (checkpoint / "train_config.json").write_text(json.dumps({"dataset": {"repo_id": _arg("dataset.repo_id", "")}}))


if __name__ == "__main__":
    main()
