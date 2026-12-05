"""A stand-in for a team's own eval script: reads a checkpoint (here a JSON file with a skill),
runs N episodes per task from a seed, and writes Kepler's row contract to {out}/kepler_rows.jsonl."""
import argparse
import json
import pathlib
import random

parser = argparse.ArgumentParser()
parser.add_argument("--ckpt", required=True)
parser.add_argument("--out", required=True)
parser.add_argument("--episodes", type=int, required=True)
parser.add_argument("--seed", type=int, required=True)
args = parser.parse_args()

skill = json.loads(pathlib.Path(args.ckpt).read_text())["skill"]
out = pathlib.Path(args.out)
out.mkdir(parents=True, exist_ok=True)
with (out / "kepler_rows.jsonl").open("w") as handle:
    for task in ("pick-cube", "open-drawer"):
        for i in range(args.episodes):
            seed = args.seed + i
            # The same seed is the same start for every checkpoint: success depends on skill vs the start's difficulty.
            difficulty = random.Random(f"{task}-{seed}").random()
            handle.write(json.dumps({"task": task, "episode": i, "seed": seed, "success": skill > difficulty}) + "\n")
print("wrote rows")
