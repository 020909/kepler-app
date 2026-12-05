"""Write kepler_rows.jsonl from any evaluation, so Kepler can judge it.

Copy this file next to your eval script (it has no dependencies). One line per episode:

    from kepler_rows import KeplerRows

    with KeplerRows("results/step_20000") as rows:          # writes results/step_20000/kepler_rows.jsonl
        for task in tasks:
            for i, seed in enumerate(range(1000, 1050)):     # use the same seeds for every checkpoint
                success = run_episode(policy, task, seed)
                rows.add(task=task, episode=i, seed=seed, success=success)

Then: Train > Watch a run (with your eval as the command), Evaluate > Import results, or
`node --experimental-strip-types bin/kepler-gate.mjs results/main results/step_20000` in CI.
"""
import json
import os


class KeplerRows:
    def __init__(self, out_dir, filename="kepler_rows.jsonl"):
        os.makedirs(out_dir, exist_ok=True)
        self.path = os.path.join(out_dir, filename)
        self._seen = set()
        self._handle = None

    def __enter__(self):
        self._handle = open(self.path, "w", encoding="utf-8")
        return self

    def add(self, task, episode, seed, success, reward=None):
        """success: True/False, or a score in [0, 1] (Kepler counts >= 0.5 as a success)."""
        key = (str(task), int(seed))
        if key in self._seen:
            raise ValueError(f"{task} seed {seed} is reported twice")
        self._seen.add(key)
        row = {"task": str(task), "episode": int(episode), "seed": int(seed), "success": bool(success) if isinstance(success, bool) else float(success)}
        if reward is not None:
            row["reward"] = float(reward)
        self._handle.write(json.dumps(row) + "\n")
        self._handle.flush()

    def __exit__(self, *exc):
        self._handle.close()
        return False
